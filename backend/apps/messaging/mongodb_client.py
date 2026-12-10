import json
import os
import sqlite3
import threading
import time
import uuid
from copy import deepcopy
from datetime import datetime, timezone
from django.conf import settings
from pymongo import MongoClient

MONGODB_URI = os.getenv(
    'MONGODB_URI',
    'mongodb+srv://gk5139272_db_user:5R7NkdIeMpT2mwPy@cluster0.czkhrij.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0'
)
DB_NAME = os.getenv('MONGODB_DB_NAME', 'nexus_chat')

_client = None
_mongo_failed_until = 0.0
_local_db = None
_local_lock = threading.RLock()


def _get_nested(doc: dict, dotted_key: str):
    cur = doc
    for part in dotted_key.split('.'):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


def _set_nested(doc: dict, dotted_key: str, value):
    parts = dotted_key.split('.')
    cur = doc
    for part in parts[:-1]:
        if part not in cur or not isinstance(cur[part], dict):
            cur[part] = {}
        cur = cur[part]
    cur[parts[-1]] = value


def _match_condition(doc: dict, query: dict) -> bool:
    if not query:
        return True
    for k, v in query.items():
        if k == '$or':
            if not any(_match_condition(doc, sub) for sub in v):
                return False
            continue
        if k == '$and':
            if not all(_match_condition(doc, sub) for sub in v):
                return False
            continue
        val = _get_nested(doc, k)
        if isinstance(v, dict):
            for op, target in v.items():
                if op == '$ne':
                    if isinstance(val, list):
                        if target in val:
                            return False
                    elif val == target:
                        return False
                elif op == '$exists':
                    exists = val is not None
                    if bool(target) != exists:
                        return False
                elif op == '$in':
                    if isinstance(val, list):
                        if not any(item in target for item in val):
                            return False
                    elif val not in target:
                        return False
        else:
            if isinstance(val, list) and not isinstance(v, list):
                if v not in val:
                    return False
            elif val != v:
                return False
    return True


class _UpdateResult:
    def __init__(self, matched_count: int, modified_count: int):
        self.matched_count = matched_count
        self.modified_count = modified_count


class _LocalCursor:
    def __init__(self, docs: list[dict]):
        self._docs = docs

    def sort(self, field: str, direction: int = 1):
        reverse = direction < 0
        self._docs.sort(key=lambda d: str(_get_nested(d, field) or ''), reverse=reverse)
        return self

    def limit(self, n: int):
        if n and n > 0:
            self._docs = self._docs[:n]
        return self

    def __iter__(self):
        return iter(self._docs)


class _LocalCollection:
    def __init__(self, db_path: str, name: str):
        self._db_path = db_path
        self._name = name

    def _connect(self):
        conn = sqlite3.connect(self._db_path, timeout=15)
        conn.execute(
            "CREATE TABLE IF NOT EXISTS messaging_local_docs ("
            "collection TEXT NOT NULL, doc_id TEXT NOT NULL, payload TEXT NOT NULL, "
            "PRIMARY KEY (collection, doc_id))"
        )
        return conn

    def _load_all(self) -> list[dict]:
        with _local_lock:
            conn = self._connect()
            try:
                rows = conn.execute(
                    "SELECT payload FROM messaging_local_docs WHERE collection = ?",
                    (self._name,),
                ).fetchall()
                return [json.loads(r[0]) for r in rows]
            finally:
                conn.close()

    def _save_doc(self, doc: dict):
        doc_id = str(doc.get('_id') or doc.get('id'))
        with _local_lock:
            conn = self._connect()
            try:
                conn.execute(
                    "INSERT OR REPLACE INTO messaging_local_docs (collection, doc_id, payload) VALUES (?, ?, ?)",
                    (self._name, doc_id, json.dumps(doc)),
                )
                conn.commit()
            finally:
                conn.close()

    def find_one(self, query: dict = None):
        for doc in self._load_all():
            if _match_condition(doc, query or {}):
                return doc
        return None

    def find(self, query: dict = None):
        matched = [d for d in self._load_all() if _match_condition(d, query or {})]
        return _LocalCursor(matched)

    def count_documents(self, query: dict = None) -> int:
        return sum(1 for d in self._load_all() if _match_condition(d, query or {}))

    def insert_one(self, doc: dict):
        copy_doc = deepcopy(doc)
        if '_id' not in copy_doc:
            copy_doc['_id'] = str(copy_doc.get('id') or uuid.uuid4())
        self._save_doc(copy_doc)
        return copy_doc

    def _apply_update(self, doc: dict, update: dict) -> bool:
        modified = False
        if '$set' in update:
            for k, v in update['$set'].items():
                _set_nested(doc, k, deepcopy(v))
                modified = True
        if '$addToSet' in update:
            for k, v in update['$addToSet'].items():
                cur = _get_nested(doc, k)
                if not isinstance(cur, list):
                    cur = []
                if v not in cur:
                    cur.append(v)
                    _set_nested(doc, k, cur)
                    modified = True
        return modified

    def update_one(self, query: dict, update: dict):
        for doc in self._load_all():
            if _match_condition(doc, query):
                modified = self._apply_update(doc, update)
                if modified:
                    self._save_doc(doc)
                return _UpdateResult(1, 1 if modified else 0)
        return _UpdateResult(0, 0)

    def update_many(self, query: dict, update: dict):
        matched = 0
        modified = 0
        for doc in self._load_all():
            if _match_condition(doc, query):
                matched += 1
                if self._apply_update(doc, update):
                    self._save_doc(doc)
                    modified += 1
        return _UpdateResult(matched, modified)

    def delete_one(self, query: dict):
        for doc in self._load_all():
            if _match_condition(doc, query):
                doc_id = str(doc.get('_id') or doc.get('id'))
                with _local_lock:
                    conn = self._connect()
                    try:
                        conn.execute(
                            "DELETE FROM messaging_local_docs WHERE collection = ? AND doc_id = ?",
                            (self._name, doc_id),
                        )
                        conn.commit()
                    finally:
                        conn.close()
                return True
        return False

    def delete_many(self, query: dict):
        to_delete = [
            str(d.get('_id') or d.get('id'))
            for d in self._load_all()
            if _match_condition(d, query)
        ]
        if to_delete:
            with _local_lock:
                conn = self._connect()
                try:
                    conn.executemany(
                        "DELETE FROM messaging_local_docs WHERE collection = ? AND doc_id = ?",
                        [(self._name, did) for did in to_delete],
                    )
                    conn.commit()
                finally:
                    conn.close()
        return len(to_delete)


class _LocalSQLiteMongoDB:
    """SQLite-backed Mongo-compatible fallback when MongoDB Atlas is unreachable."""

    def __init__(self, db_path: str):
        self._db_path = db_path
        self._seeded = False
        self._collections: dict[str, _LocalCollection] = {}

    def _ensure_seeded_from_orm(self):
        if self._seeded:
            return
        with _local_lock:
            if self._seeded:
                return
            self._seeded = True
            convs_col = _LocalCollection(self._db_path, 'conversations')
            msgs_col = _LocalCollection(self._db_path, 'messages')
            if convs_col.count_documents({}) > 0:
                return
            try:
                from apps.messaging.models import Conversation, Message
                for conv in Conversation.objects.prefetch_related('participants__user').all():
                    parts = list(conv.participants.select_related('user').all())
                    if not parts:
                        continue
                    usernames = sorted([p.user.username.lower() for p in parts])
                    user_ids = sorted([str(p.user.id) for p in parts])
                    p_details = {
                        p.user.username.lower(): {
                            'id': str(p.user.id),
                            'username': p.user.username,
                            'display_name': p.user.display_name or p.user.username,
                            'avatar': p.user.avatar.url if p.user.avatar else None,
                        }
                        for p in parts
                    }
                    conv_msgs = list(Message.objects.filter(conversation=conv).select_related('sender').order_by('created_at'))
                    last_msg_doc = None
                    for m in conv_msgs:
                        m_iso = m.created_at.isoformat() if m.created_at else datetime.now(timezone.utc).isoformat()
                        sender_doc = {
                            'id': str(m.sender.id),
                            'username': m.sender.username,
                            'display_name': m.sender.display_name or m.sender.username,
                            'avatar': m.sender.avatar.url if m.sender.avatar else None,
                        }
                        m_doc = {
                            '_id': str(m.id),
                            'id': str(m.id),
                            'conversation_id': str(conv.id),
                            'sender': sender_doc,
                            'content': m.content,
                            'type': 'text',
                            'attachments': [],
                            'metadata': {},
                            'reply_to': None,
                            'reactions': [],
                            'is_read': bool(m.is_read),
                            'status': 'read' if m.is_read else 'delivered',
                            'delivered_at': m_iso,
                            'read_at': m_iso if m.is_read else None,
                            'created_at': m_iso,
                        }
                        msgs_col.insert_one(m_doc)
                        last_msg_doc = {
                            'content': m.content,
                            'type': 'text',
                            'sender': {'username': m.sender.username},
                            'sender_username': m.sender.username,
                            'created_at': m_iso,
                        }
                    c_doc = {
                        '_id': str(conv.id),
                        'id': str(conv.id),
                        'participants': usernames,
                        'participant_ids': user_ids,
                        'participant_details': p_details,
                        'status': 'active',
                        'requested_by': None,
                        'requested_by_id': None,
                        'created_at': conv.created_at.isoformat() if conv.created_at else datetime.now(timezone.utc).isoformat(),
                        'updated_at': (
                            last_msg_doc['created_at']
                            if last_msg_doc
                            else (conv.updated_at.isoformat() if conv.updated_at else datetime.now(timezone.utc).isoformat())
                        ),
                        'last_message': last_msg_doc,
                    }
                    convs_col.insert_one(c_doc)
            except Exception:
                pass

    def __getitem__(self, name: str) -> _LocalCollection:
        self._ensure_seeded_from_orm()
        if name not in self._collections:
            self._collections[name] = _LocalCollection(self._db_path, name)
        return self._collections[name]


def _get_local_db() -> _LocalSQLiteMongoDB:
    global _local_db
    if _local_db is None:
        db_path = str(settings.DATABASES.get('default', {}).get('NAME') or 'db.sqlite3')
        _local_db = _LocalSQLiteMongoDB(db_path)
    return _local_db


def get_db():
    global _client, _mongo_failed_until
    now = time.time()
    if now < _mongo_failed_until:
        return _get_local_db()
    try:
        if _client is None:
            _client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=2500)
        _client.admin.command('ping')
        return _client[DB_NAME]
    except Exception:
        _mongo_failed_until = now + 120.0
        _client = None
        return _get_local_db()

def get_or_create_conversation(user1_username: str, user2_username: str, user1_info=None, user2_info=None, status: str = 'active', requested_by: str = None, user1_id: str = None, user2_id: str = None, requested_by_id: str = None):
    db = get_db()
    convs = db['conversations']
    
    participants = sorted([user1_username.lower(), user2_username.lower()])
    participant_ids = sorted([str(user1_id), str(user2_id)]) if (user1_id and user2_id) else None

    # Query conversation by immutable participant_ids if available, or usernames
    conv = None
    if participant_ids:
        conv = convs.find_one({'participant_ids': participant_ids})
    if not conv:
        conv = convs.find_one({'participants': participants})
    
    if not conv:
        conv_id = str(uuid.uuid4())
        conv = {
            '_id': conv_id,
            'id': conv_id,
            'participants': participants,
            'participant_ids': participant_ids or [],
            'participant_details': {
                user1_username.lower(): user1_info or {'username': user1_username, 'id': str(user1_id) if user1_id else None},
                user2_username.lower(): user2_info or {'username': user2_username, 'id': str(user2_id) if user2_id else None},
            },
            'status': status,  # 'active' or 'pending_request'
            'requested_by': requested_by.lower() if requested_by else None,
            'requested_by_id': str(requested_by_id) if requested_by_id else None,
            'created_at': datetime.now(timezone.utc).isoformat(),
            'updated_at': datetime.now(timezone.utc).isoformat(),
            'last_message': None,
        }
        convs.insert_one(conv)
    elif participant_ids and not conv.get('participant_ids'):
        # Backfill participant_ids if missing
        convs.update_one({'_id': conv['_id']}, {'$set': {'participant_ids': participant_ids}})
        conv['participant_ids'] = participant_ids
    return conv

def list_conversations(username: str, filter_type: str = 'inbox', user_id: str = None):
    db = get_db()
    uname = (username or '').strip().lower()
    uid = str(user_id) if user_id else None

    member_filter = (
        {'$or': [{'participants': uname}, {'participant_ids': uid}]}
        if uid
        else {'participants': uname}
    )

    if filter_type == 'requests':
        not_requester = (
            {'$and': [{'requested_by': {'$ne': uname}}, {'requested_by_id': {'$ne': uid}}]}
            if uid
            else {'requested_by': {'$ne': uname}}
        )
        query = {
            '$and': [
                member_filter,
                {'status': 'pending_request'},
                not_requester,
            ]
        }
    else:
        # Default 'inbox': active conversations OR requests initiated by this user
        is_requester = (
            {'$or': [{'requested_by': uname}, {'requested_by_id': uid}]}
            if uid
            else {'requested_by': uname}
        )
        query = {
            '$and': [
                member_filter,
                {
                    '$or': [
                        {'status': 'active'},
                        {'status': {'$exists': False}},
                        {'$and': [{'status': 'pending_request'}, is_requester]},
                    ]
                },
            ]
        }

    cursor = db['conversations'].find(query).sort('updated_at', -1)

    results = []
    for doc in cursor:
        doc['id'] = str(doc.get('_id', doc.get('id')))
        doc.pop('_id', None)
        results.append(doc)
    return results

def get_unread_count(conv_id: str, username: str) -> int:
    db = get_db()
    uname = (username or '').strip().lower()
    if not uname:
        return 0
    count = 0
    for msg in db['messages'].find({'conversation_id': conv_id, 'is_read': {'$ne': True}}):
        sender_uname = str((msg.get('sender') or {}).get('username', '')).lower()
        if sender_uname and sender_uname != uname and msg.get('status') != 'read':
            count += 1
    return count


def get_pending_requests_count(username: str, user_id: str = None):
    db = get_db()
    uname = (username or '').strip().lower()
    uid = str(user_id) if user_id else None
    member_filter = (
        {'$or': [{'participants': uname}, {'participant_ids': uid}]}
        if uid
        else {'participants': uname}
    )
    not_requester = (
        {'$and': [{'requested_by': {'$ne': uname}}, {'requested_by_id': {'$ne': uid}}]}
        if uid
        else {'requested_by': {'$ne': uname}}
    )
    return db['conversations'].count_documents({
        '$and': [
            member_filter,
            {'status': 'pending_request'},
            not_requester,
        ]
    })

def accept_conversation_request(conv_id: str, accepter_username: str):
    db = get_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    db['conversations'].update_one(
        {'$or': [{'_id': conv_id}, {'id': conv_id}]},
        {
            '$set': {
                'status': 'active',
                'accepted_at': now_iso,
                'accepted_by': accepter_username.lower()
            }
        }
    )
    return get_conversation(conv_id)

def delete_conversation(conv_id: str):
    db = get_db()
    db['conversations'].delete_one({'$or': [{'_id': conv_id}, {'id': conv_id}]})
    db['messages'].delete_many({'conversation_id': conv_id})
    return True

def get_conversation(conv_id: str):
    db = get_db()
    doc = db['conversations'].find_one({'$or': [{'_id': conv_id}, {'id': conv_id}]})
    if doc:
        doc['id'] = str(doc.get('_id', doc.get('id')))
        doc.pop('_id', None)
    return doc

def get_messages(conv_id: str, limit: int = 100, username: str = None, user_id: str = None):
    db = get_db()
    query = {'conversation_id': conv_id}
    
    # Priority: authoritative immutable user_id UUID check
    if user_id:
        query['deleted_for_ids'] = {'$ne': str(user_id)}
    elif username:
        query['deleted_for'] = {'$ne': username.lower()}

    cursor = db['messages'].find(query).sort('created_at', 1).limit(limit)
    
    results = []
    for doc in cursor:
        doc['id'] = str(doc.get('_id', doc.get('id')))
        doc.pop('_id', None)
        if doc.get('is_deleted'):
            doc['content'] = 'This message was deleted'
            doc['attachments'] = []
            doc['reactions'] = []
        results.append(doc)
    return results

def edit_message(conv_id: str, msg_id: str, new_content: str, user_id: str = None, username: str = None):
    db = get_db()
    msg = db['messages'].find_one({'$or': [{'_id': msg_id}, {'id': msg_id}]})
    if not msg:
        return None, 'Message not found.'
    if msg.get('is_deleted'):
        return None, 'Cannot edit a deleted message.'

    sender = msg.get('sender', {})
    sender_uid = str(sender.get('id', ''))
    sender_uname = str(sender.get('username', '')).lower()
    
    # Verify authorship
    is_owner = False
    if user_id and sender_uid and str(user_id) == sender_uid:
        is_owner = True
    elif username and sender_uname and username.lower() == sender_uname:
        is_owner = True

    if not is_owner:
        return None, 'You can only edit your own messages.'

    now_iso = datetime.now(timezone.utc).isoformat()
    # Atomic conditional update preventing concurrent overwrite of deleted message
    res = db['messages'].update_one(
        {'$or': [{'_id': msg_id}, {'id': msg_id}], 'is_deleted': {'$ne': True}},
        {
            '$set': {
                'content': new_content,
                'edited': True,
                'edited_at': now_iso,
                'updated_at': now_iso,
            }
        }
    )
    if res.matched_count == 0:
        return None, 'Cannot edit a deleted message.'

    msg['content'] = new_content
    msg['edited'] = True
    msg['edited_at'] = now_iso
    msg['updated_at'] = now_iso
    msg['id'] = str(msg.get('_id', msg.get('id')))
    msg.pop('_id', None)
    return msg, None

def delete_message_for_everyone(conv_id: str, msg_id: str, user_id: str = None, username: str = None):
    db = get_db()
    msg = db['messages'].find_one({'$or': [{'_id': msg_id}, {'id': msg_id}]})
    if not msg:
        return None, 'Message not found.'

    sender = msg.get('sender', {})
    sender_uid = str(sender.get('id', ''))
    sender_uname = str(sender.get('username', '')).lower()

    # Only original sender can delete for everyone
    is_owner = False
    if user_id and sender_uid and str(user_id) == sender_uid:
        is_owner = True
    elif username and sender_uname and username.lower() == sender_uname:
        is_owner = True

    if not is_owner:
        return None, 'Only the sender can delete a message for everyone.'

    now_iso = datetime.now(timezone.utc).isoformat()
    # Atomic conditional update
    db['messages'].update_one(
        {'$or': [{'_id': msg_id}, {'id': msg_id}], 'is_deleted': {'$ne': True}},
        {
            '$set': {
                'is_deleted': True,
                'deleted_at': now_iso,
                'content': 'This message was deleted',
                'attachments': [],
                'reactions': [],
                'updated_at': now_iso,
            }
        }
    )
    msg['is_deleted'] = True
    msg['deleted_at'] = now_iso
    msg['content'] = 'This message was deleted'
    msg['attachments'] = []
    msg['reactions'] = []
    msg['id'] = str(msg.get('_id', msg.get('id')))
    msg.pop('_id', None)
    return msg, None

def delete_message_for_me(conv_id: str, msg_id: str, user_id: str = None, username: str = None):
    db = get_db()
    msg = db['messages'].find_one({'$or': [{'_id': msg_id}, {'id': msg_id}]})
    if not msg:
        return False, 'Message not found.'

    updates = {}
    if user_id:
        updates['deleted_for_ids'] = str(user_id)
    if username:
        updates['deleted_for'] = username.lower()

    db['messages'].update_one(
        {'$or': [{'_id': msg_id}, {'id': msg_id}]},
        {'$addToSet': updates}
    )
    return True, None

def save_message(conv_id: str, sender: dict, content: str = '', msg_type: str = 'text', attachments: list = None, metadata: dict = None, status: str = 'sent', reply_to: dict = None):
    db = get_db()
    msg_id = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).isoformat()

    # Process and validate reply_to
    reply_to_doc = None
    if reply_to and isinstance(reply_to, dict) and reply_to.get('id'):
        parent_id = str(reply_to.get('id'))
        parent_msg = db['messages'].find_one({'$or': [{'_id': parent_id}, {'id': parent_id}], 'conversation_id': conv_id})
        if parent_msg:
            parent_sender = parent_msg.get('sender', {})
            parent_content = parent_msg.get('content', '')
            if parent_msg.get('is_deleted'):
                parent_content = 'This message was deleted'
            elif not parent_content and parent_msg.get('attachments'):
                parent_content = f"[{parent_msg.get('type', 'Attachment').capitalize()}]"

            reply_to_doc = {
                'id': str(parent_msg.get('_id', parent_msg.get('id'))),
                'content': parent_content[:150] if parent_content else f"[{parent_msg.get('type', 'Message')}]",
                'type': parent_msg.get('type', 'text'),
                'sender_username': parent_sender.get('username', ''),
                'sender_display_name': parent_sender.get('display_name', parent_sender.get('username', '')),
                'is_deleted': bool(parent_msg.get('is_deleted', False)),
            }
        elif reply_to.get('content'):
            reply_to_doc = reply_to
    
    msg_doc = {
        '_id': msg_id,
        'id': msg_id,
        'conversation_id': conv_id,
        'sender': sender,
        'content': content,
        'type': msg_type or 'text',
        'attachments': attachments or [],
        'metadata': metadata or {},
        'reply_to': reply_to_doc,
        'reactions': [],
        'is_read': False,
        'status': status or 'sent',
        'delivered_at': now_iso if status == 'delivered' else None,
        'read_at': None,
        'created_at': now_iso,
    }
    
    db['messages'].insert_one(msg_doc)
    
    # Update conversation's updated_at and last_message
    db['conversations'].update_one(
        {'$or': [{'_id': conv_id}, {'id': conv_id}]},
        {
            '$set': {
                'updated_at': now_iso,
                'last_message': {
                    'content': content or f'Sent {msg_type}',
                    'type': msg_type,
                    'sender': {'username': sender.get('username')},
                    'sender_username': sender.get('username'),
                    'created_at': now_iso,
                }
            }
        }
    )
    
    msg_doc.pop('_id', None)
    return msg_doc

def mark_messages_delivered(conv_id: str, recipient_username: str):
    db = get_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    result = db['messages'].update_many(
        {
            'conversation_id': conv_id,
            'sender.username': {'$ne': recipient_username},
            'status': 'sent'
        },
        {
            '$set': {
                'status': 'delivered',
                'delivered_at': now_iso,
            }
        }
    )
    return now_iso if result.modified_count > 0 else None

def vote_poll(conv_id: str, msg_id: str, option_id: str, username: str):
    db = get_db()
    msg = db['messages'].find_one({'id': msg_id})
    if not msg or msg.get('type') != 'poll':
        return None
    
    metadata = msg.get('metadata', {})
    is_multiple = metadata.get('is_multiple_choice', False) or metadata.get('poll_type') == 'multiple'
    options = metadata.get('options', [])
    
    if is_multiple:
        # Multiple choice: toggle this option without clearing others
        for opt in options:
            if str(opt.get('id')) == str(option_id):
                voters = opt.get('voters', [])
                if username in voters:
                    voters.remove(username)
                else:
                    voters.append(username)
                opt['voters'] = voters
                opt['votes'] = len(voters)
    else:
        # Single choice: clear from others, toggle or select this one
        for opt in options:
            voters = opt.get('voters', [])
            if str(opt.get('id')) == str(option_id):
                if username in voters:
                    voters.remove(username)
                else:
                    voters.append(username)
            else:
                if username in voters:
                    voters.remove(username)
            opt['voters'] = voters
            opt['votes'] = len(voters)
        
    total_votes = sum(o.get('votes', 0) for o in options)
    metadata['options'] = options
    metadata['total_votes'] = total_votes

    db['messages'].update_one(
        {'id': msg_id},
        {'$set': {'metadata.options': options, 'metadata.total_votes': total_votes}}
    )
    msg['metadata'] = metadata
    msg.pop('_id', None)
    return msg

def rsvp_event(conv_id: str, msg_id: str, status: str, username: str):
    db = get_db()
    msg = db['messages'].find_one({'id': msg_id})
    if not msg or msg.get('type') != 'event':
        return None
    
    event_data = msg.get('metadata', {})
    rsvps = event_data.get('rsvps', {'going': [], 'maybe': [], 'declined': []})
    for k in rsvps:
        if username in rsvps[k]:
            rsvps[k].remove(username)
            
    if status in rsvps:
        rsvps[status].append(username)
        
    event_data['rsvps'] = rsvps
    db['messages'].update_one(
        {'id': msg_id},
        {'$set': {'metadata.rsvps': rsvps}}
    )
    msg['metadata']['rsvps'] = rsvps
    msg.pop('_id', None)
    return msg

def add_reaction(conv_id: str, msg_id: str, emoji: str, username: str, user_id: str = None):
    db = get_db()
    msg = db['messages'].find_one({'id': msg_id})
    if not msg:
        return None
    
    reactions = msg.get('reactions', [])
    uname = username.lower()
    uid = str(user_id) if user_id else None

    # One reaction per user per message enforcement:
    # Find any existing reaction from this user by username or immutable user_id
    existing = None
    for r in reactions:
        r_uname = str(r.get('username', '')).lower()
        r_uid = str(r.get('user_id', '')) if r.get('user_id') else None
        if (uid and r_uid and r_uid == uid) or (uname and r_uname == uname):
            existing = r
            break

    if existing:
        if existing.get('emoji') == emoji:
            # Same emoji clicked again -> toggle off (remove)
            reactions.remove(existing)
        else:
            # Different emoji clicked -> change reaction to new emoji
            existing['emoji'] = emoji
            existing['updated_at'] = datetime.now(timezone.utc).isoformat()
            if uid:
                existing['user_id'] = uid
    else:
        # First reaction from this user on this message
        reactions.append({
            'emoji': emoji,
            'username': username,
            'user_id': uid,
            'created_at': datetime.now(timezone.utc).isoformat(),
        })
        
    db['messages'].update_one(
        {'id': msg_id},
        {'$set': {'reactions': reactions}}
    )
    msg['reactions'] = reactions
    msg.pop('_id', None)
    return msg

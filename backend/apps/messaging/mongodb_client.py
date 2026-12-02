import os
import uuid
from datetime import datetime, timezone
from pymongo import MongoClient

MONGODB_URI = os.getenv(
    'MONGODB_URI',
    'mongodb+srv://gk5139272_db_user:5R7NkdIeMpT2mwPy@cluster0.czkhrij.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0'
)
DB_NAME = os.getenv('MONGODB_DB_NAME', 'nexus_chat')

_client = None

def get_db():
    global _client
    if _client is None:
        _client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
    return _client[DB_NAME]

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

def list_conversations(username: str, filter_type: str = 'inbox'):
    db = get_db()
    uname = username.lower()

    if filter_type == 'requests':
        query = {
            'participants': uname,
            'status': 'pending_request',
            'requested_by': {'$ne': uname}
        }
    else:
        # Default 'inbox': active conversations OR requests initiated by this user
        query = {
            'participants': uname,
            '$or': [
                {'status': 'active'},
                {'status': {'$exists': False}},
                {'$and': [{'status': 'pending_request'}, {'requested_by': uname}]}
            ]
        }

    cursor = db['conversations'].find(query).sort('updated_at', -1)
    
    results = []
    for doc in cursor:
        doc['id'] = str(doc.get('_id', doc.get('id')))
        doc.pop('_id', None)
        results.append(doc)
    return results

def get_pending_requests_count(username: str):
    db = get_db()
    uname = username.lower()
    return db['conversations'].count_documents({
        'participants': uname,
        'status': 'pending_request',
        'requested_by': {'$ne': uname}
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

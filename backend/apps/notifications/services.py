import os
import uuid
from datetime import datetime, timedelta, timezone
from collections import defaultdict
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from apps.messaging.mongodb_client import get_db
from .models import Notification


def get_notifications_col():
    db = get_db()
    col = db['notifications']
    try:
        col.create_index([('recipient_id', 1), ('created_at', -1)])
        col.create_index([('recipient_id', 1), ('is_read', 1)])
        col.create_index([('recipient_id', 1), ('idempotency_key', 1)], sparse=True)
        col.create_index([('recipient_id', 1), ('delivery_status', 1)])
    except Exception:
        pass
    return col


def get_preferences_col():
    db = get_db()
    col = db['notification_preferences']
    try:
        col.create_index('user_id', unique=True)
    except Exception:
        pass
    return col


def get_push_subscriptions_col():
    db = get_db()
    col = db['push_subscriptions']
    try:
        col.create_index([('user_id', 1), ('endpoint', 1)], unique=True)
    except Exception:
        pass
    return col


def get_user_preferences(user_id: str) -> dict:
    default_prefs = {
        'messages': True,
        'requests': True,
        'reactions': True,
        'replies': True,
        'follows': True,
        'likes': True,
        'mentions': True,
        'reposts': True,
        'email': False,
        'push': True,
        'digest_enabled': True,
        'digest_frequency': 'daily',
        'quiet_hours_enabled': False,
        'quiet_hours_start': '22:00',
        'quiet_hours_end': '07:00',
    }
    col = get_preferences_col()
    record = col.find_one({'user_id': str(user_id)})
    if not record:
        return default_prefs
    default_prefs.update({k: v for k, v in record.get('preferences', {}).items()})
    return default_prefs


def update_user_preferences(user_id: str, new_prefs: dict) -> dict:
    current = get_user_preferences(user_id)
    current.update(new_prefs)
    col = get_preferences_col()
    col.update_one(
        {'user_id': str(user_id)},
        {'$set': {'user_id': str(user_id), 'preferences': current, 'updated_at': datetime.now(timezone.utc).isoformat()}},
        upsert=True
    )
    return current


def is_in_quiet_hours(prefs: dict, check_dt: datetime = None) -> bool:
    """
    Checks if the current UTC time falls within the user's configured quiet hours window.
    Supports both overnight windows (e.g. 22:00 -> 07:00) and same-day windows (13:00 -> 15:00).
    """
    if not prefs.get('quiet_hours_enabled', False):
        return False

    try:
        start_str = prefs.get('quiet_hours_start', '22:00')
        end_str = prefs.get('quiet_hours_end', '07:00')
        sh, sm = map(int, start_str.split(':'))
        eh, em = map(int, end_str.split(':'))
        start_mins = sh * 60 + sm
        end_mins = eh * 60 + em

        now = check_dt or datetime.now(timezone.utc)
        cur_mins = now.hour * 60 + now.minute

        if start_mins <= end_mins:
            return start_mins <= cur_mins < end_mins
        else:
            # Overnight wrap-around
            return cur_mins >= start_mins or cur_mins < end_mins
    except Exception:
        return False


def _compute_notification_priority(notification_type: str, sender=None) -> str:
    """Smart Notification Prioritization."""
    if notification_type in ('new_message', 'message_request', 'mention', 'moderation_alert'):
        return 'high'
    if notification_type in ('reply', 'follow', 'repost', 'quote'):
        if sender and getattr(sender, 'is_verified', False):
            return 'high'
        return 'normal'
    return 'low'


def create_notification(
    recipient,
    sender,
    notification_type: str,
    title: str,
    content: str,
    link: str = '',
    metadata: dict = None,
    post=None,
    idempotency_key: str = None
) -> dict:
    """
    Creates and dispatches a persistent notification to MongoDB (authoritative store),
    enforcing user preferences, quiet hours, smart priority, deduplication via idempotency_key,
    delivery status tracking, and WebSocket broadcast using immutable user UUID.
    """
    if str(recipient.id) == str(sender.id):
        return None

    prefs = get_user_preferences(str(recipient.id))
    pref_key_map = {
        'new_message': 'messages',
        'message_request': 'requests',
        'reaction': 'reactions',
        'reply': 'replies',
        'follow': 'follows',
        'like': 'likes',
        'mention': 'mentions',
        'repost': 'reposts',
    }
    target_key = pref_key_map.get(notification_type)
    if target_key and not prefs.get(target_key, True):
        return None

    col = get_notifications_col()

    if idempotency_key:
        existing = col.find_one({'recipient_id': str(recipient.id), 'idempotency_key': idempotency_key})
        if existing:
            return existing

    notif_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()
    quiet_active = is_in_quiet_hours(prefs, now)
    priority = _compute_notification_priority(notification_type, sender)
    delivery_status = 'deferred_quiet_hours' if quiet_active else 'sent'

    avatar_url = None
    if hasattr(sender, 'avatar') and sender.avatar:
        try:
            avatar_url = sender.avatar.url
        except Exception:
            avatar_url = None

    doc = {
        '_id': notif_id,
        'id': notif_id,
        'idempotency_key': idempotency_key,
        'recipient_id': str(recipient.id),
        'recipient_username': recipient.username.lower(),
        'sender_id': str(sender.id),
        'sender_username': sender.username.lower(),
        'sender': {
            'id': str(sender.id),
            'username': sender.username,
            'display_name': getattr(sender, 'display_name', '') or sender.username,
            'avatar': avatar_url,
        },
        'type': notification_type,
        'priority': priority,
        'delivery_status': delivery_status,
        'title': title,
        'content': content,
        'link': link,
        'metadata': metadata or {},
        'is_read': False,
        'delivered_at': None,
        'read_at': None,
        'created_at': now_iso,
    }

    # 1. Authoritative Save to MongoDB
    col.insert_one(doc)

    # 2. Dual-save to Django for relational queries
    try:
        Notification.objects.create(
            id=uuid.UUID(notif_id),
            recipient=recipient,
            sender=sender,
            notification_type=notification_type,
            title=title,
            content=content,
            link=link,
            metadata=metadata or {},
            post=post,
            is_read=False,
        )
    except Exception as e:
        print(f"Notice: Django Notification sync note: {e}")

    # 3. Compute new unread count
    unread_count = col.count_documents({'recipient_id': str(recipient.id), 'is_read': False})

    # 4. Suppress real-time WebSocket popups during Quiet Hours (unless urgent high-priority security)
    if not quiet_active:
        try:
            channel_layer = get_channel_layer()
            if channel_layer:
                event_payload = {
                    'type': 'notification_message',
                    'notification': doc,
                    'unread_count': unread_count,
                }
                async_to_sync(channel_layer.group_send)(
                    f"notifications_{str(recipient.id)}",
                    event_payload
                )
                async_to_sync(channel_layer.group_send)(
                    f"notifications_{recipient.username.lower()}",
                    event_payload
                )
        except Exception as e:
            print(f"Warning: Channel layer broadcast failed: {e}")

    return doc


def get_user_notifications(user_id: str, filter_type: str = None, limit: int = 50, skip: int = 0) -> list:
    col = get_notifications_col()
    query = {'recipient_id': str(user_id)}

    if filter_type == 'unread':
        query['is_read'] = False
    elif filter_type == 'messages':
        query['type'] = {'$in': ['new_message', 'message_request']}
    elif filter_type == 'mentions':
        query['type'] = {'$in': ['reply', 'quote', 'mention', 'reaction']}
    elif filter_type == 'high_priority':
        query['priority'] = 'high'

    cursor = col.find(query).sort('created_at', -1).skip(skip).limit(limit)
    return list(cursor)


def get_grouped_notifications(user_id: str, limit: int = 30) -> list:
    """
    NOVA 2.7 Notification Grouping:
    Combines repeated likes, reactions, follows, and reposts on the same target
    into clean summary cards (e.g. 'Alice and 2 others liked your post').
    """
    raw = get_user_notifications(user_id, limit=100)
    groupable_types = {'like', 'reaction', 'follow', 'repost'}

    grouped_buckets = {}
    ordered_output = []

    for doc in raw:
        ntype = doc.get('type')
        link = doc.get('link', '')
        if ntype in groupable_types:
            key = f"{ntype}:{link}"
            if key not in grouped_buckets:
                bucket = {
                    'id': doc['id'],
                    'is_grouped': False,
                    'type': ntype,
                    'priority': doc.get('priority', 'normal'),
                    'count': 1,
                    'actors': [doc.get('sender')],
                    'notification_ids': [doc['id']],
                    'title': doc.get('title', ''),
                    'content': doc.get('content', ''),
                    'link': link,
                    'is_read': doc.get('is_read', False),
                    'created_at': doc.get('created_at'),
                }
                grouped_buckets[key] = bucket
                ordered_output.append(bucket)
            else:
                bucket = grouped_buckets[key]
                sender = doc.get('sender')
                sender_ids = {a.get('id') for a in bucket['actors'] if a}
                if sender and sender.get('id') not in sender_ids:
                    bucket['actors'].append(sender)
                bucket['count'] += 1
                bucket['notification_ids'].append(doc['id'])
                bucket['is_grouped'] = True
                if not doc.get('is_read', False):
                    bucket['is_read'] = False

                first_name = bucket['actors'][0].get('display_name') or bucket['actors'][0].get('username', 'Someone')
                others = bucket['count'] - 1
                verb_map = {
                    'like': 'liked your post',
                    'reaction': 'reacted to your message',
                    'follow': 'started following you',
                    'repost': 'reposted your post',
                }
                verb = verb_map.get(ntype, 'interacted with you')
                bucket['title'] = f"{first_name} and {others} other{'s' if others > 1 else ''} {verb}"
        else:
            ordered_output.append({
                **doc,
                'is_grouped': False,
                'count': 1,
                'actors': [doc.get('sender')] if doc.get('sender') else [],
                'notification_ids': [doc['id']],
            })

    return ordered_output[:limit]


def generate_activity_digest(user_id: str, period: str = 'daily') -> dict:
    """
    NOVA 2.7 Digest Notifications:
    Generates a daily (24h) or weekly (7d) engagement summary for the user.
    """
    hours = 168 if period == 'weekly' else 24
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()

    col = get_notifications_col()
    recent = list(col.find({
        'recipient_id': str(user_id),
        'created_at': {'$gte': cutoff}
    }).sort('created_at', -1))

    counts = defaultdict(int)
    unread_total = 0
    highlights = []

    for doc in recent:
        counts[doc.get('type', 'other')] += 1
        if not doc.get('is_read', False):
            unread_total += 1
        if doc.get('priority') == 'high' and len(highlights) < 5:
            highlights.append({
                'id': doc['id'],
                'type': doc.get('type'),
                'title': doc.get('title'),
                'created_at': doc.get('created_at'),
            })

    return {
        'user_id': str(user_id),
        'period': period,
        'window_hours': hours,
        'total_events': len(recent),
        'unread_in_window': unread_total,
        'summary_counts': {
            'new_followers': counts['follow'],
            'likes': counts['like'],
            'replies': counts['reply'],
            'reposts': counts['repost'],
            'messages': counts['new_message'] + counts['message_request'],
            'reactions': counts['reaction'],
        },
        'highlights': highlights,
        'generated_at': datetime.now(timezone.utc).isoformat(),
    }


def save_push_subscription(user_id: str, subscription: dict) -> dict:
    """Stores a browser/mobile Web Push API subscription (endpoint + p256dh/auth keys)."""
    col = get_push_subscriptions_col()
    endpoint = subscription.get('endpoint', '').strip()
    now_iso = datetime.now(timezone.utc).isoformat()
    col.update_one(
        {'user_id': str(user_id), 'endpoint': endpoint},
        {
            '$set': {
                'user_id': str(user_id),
                'endpoint': endpoint,
                'keys': subscription.get('keys', {}),
                'user_agent': subscription.get('user_agent', ''),
                'updated_at': now_iso,
            },
            '$setOnInsert': {'created_at': now_iso}
        },
        upsert=True
    )
    return {'subscribed': True, 'endpoint': endpoint}


def remove_push_subscription(user_id: str, endpoint: str) -> bool:
    col = get_push_subscriptions_col()
    res = col.delete_one({'user_id': str(user_id), 'endpoint': endpoint})
    return res.deleted_count > 0


def get_push_subscriptions(user_id: str) -> list:
    col = get_push_subscriptions_col()
    return list(col.find({'user_id': str(user_id)}, {'_id': 0}))


def mark_notification_delivered(user_id: str, notification_id: str) -> bool:
    col = get_notifications_col()
    now_iso = datetime.now(timezone.utc).isoformat()
    res = col.update_one(
        {'_id': str(notification_id), 'recipient_id': str(user_id)},
        {'$set': {'delivery_status': 'delivered', 'delivered_at': now_iso}}
    )
    return res.matched_count > 0


def get_notification_analytics(user_id: str) -> dict:
    """
    NOVA 2.7 Notification Delivery & Interaction Analytics.
    """
    col = get_notifications_col()
    docs = list(col.find({'recipient_id': str(user_id)}))
    total = len(docs)

    status_counts = defaultdict(int)
    type_counts = defaultdict(int)
    priority_counts = defaultdict(int)
    read_count = 0

    for d in docs:
        is_read = d.get('is_read', False)
        raw_status = d.get('delivery_status', 'sent')
        lifecycle = 'read' if is_read else raw_status
        status_counts[lifecycle] += 1
        type_counts[d.get('type', 'other')] += 1
        priority_counts[d.get('priority', 'normal')] += 1
        if is_read:
            read_count += 1

    delivered_or_read = status_counts['delivered'] + status_counts['read']
    delivered_pct = round(delivered_or_read / total * 100.0, 2) if total > 0 else 0.0
    read_rate_pct = round(read_count / total * 100.0, 2) if total > 0 else 0.0

    return {
        'user_id': str(user_id),
        'total_notifications': total,
        'read_count': read_count,
        'unread_count': total - read_count,
        'delivery_breakdown': {
            'sent': status_counts['sent'],
            'delivered': status_counts['delivered'],
            'deferred_quiet_hours': status_counts['deferred_quiet_hours'],
            'failed': status_counts['failed'],
            'read': status_counts['read'],
        },
        'delivery_rate_pct': delivered_pct,
        'open_read_rate_pct': read_rate_pct,
        'by_type': dict(type_counts),
        'by_priority': dict(priority_counts),
    }


def get_unread_count(user_id: str) -> int:
    try:
        col = get_notifications_col()
        return col.count_documents({'recipient_id': str(user_id), 'is_read': False})
    except Exception:
        try:
            return Notification.objects.filter(recipient_id=user_id, is_read=False).count()
        except Exception:
            return 0


def mark_notification_read(user_id: str, notification_id: str, username: str = None):
    try:
        col = get_notifications_col()
        now_iso = datetime.now(timezone.utc).isoformat()
        col.update_one(
            {'_id': str(notification_id), 'recipient_id': str(user_id)},
            {'$set': {'is_read': True, 'delivery_status': 'read', 'read_at': now_iso}}
        )
    except Exception:
        pass

    try:
        Notification.objects.filter(id=notification_id, recipient_id=user_id).update(is_read=True)
    except Exception:
        pass

    unread_count = get_unread_count(user_id)
    _broadcast_unread_count(user_id, username, unread_count)
    return unread_count


def mark_all_notifications_read(user_id: str, username: str = None):
    try:
        col = get_notifications_col()
        now_iso = datetime.now(timezone.utc).isoformat()
        col.update_many(
            {'recipient_id': str(user_id), 'is_read': False},
            {'$set': {'is_read': True, 'delivery_status': 'read', 'read_at': now_iso}}
        )
    except Exception:
        pass

    try:
        Notification.objects.filter(recipient_id=user_id, is_read=False).update(is_read=True)
    except Exception:
        pass

    _broadcast_unread_count(user_id, username, 0)
    return 0


def _broadcast_unread_count(user_id: str, username: str = None, unread_count: int = 0):
    try:
        channel_layer = get_channel_layer()
        if channel_layer:
            event = {
                'type': 'unread_count_message',
                'unread_count': unread_count,
            }
            if user_id:
                async_to_sync(channel_layer.group_send)(
                    f"notifications_{str(user_id)}",
                    event
                )
            if username:
                async_to_sync(channel_layer.group_send)(
                    f"notifications_{username.lower()}",
                    event
                )
    except Exception as e:
        print(f"Warning: Channel broadcast unread count failed: {e}")

import threading
from datetime import datetime, timezone
from apps.messaging.mongodb_client import get_db

# Thread-safe in-memory connection tracker:
# { user_id: { "username": str, "channels": set(channel_name, ...) } }
_lock = threading.Lock()
_USER_CONNECTIONS = {}

def get_presence_col():
    db = get_db()
    col = db['user_presence']
    try:
        col.create_index('user_id', unique=True)
        col.create_index('username')
    except Exception:
        pass
    return col

def get_presence_settings_col():
    db = get_db()
    col = db['user_presence_settings']
    try:
        col.create_index('user_id', unique=True)
    except Exception:
        pass
    return col

def get_user_presence_settings(user_id: str) -> dict:
    default_settings = {
        'show_online_status': True,
        'show_last_seen': True,
    }
    col = get_presence_settings_col()
    record = col.find_one({'user_id': str(user_id)})
    if record and 'settings' in record:
        default_settings.update(record['settings'])
    return default_settings

def update_user_presence_settings(user_id: str, new_settings: dict) -> dict:
    current = get_user_presence_settings(user_id)
    current.update({k: v for k, v in new_settings.items() if k in ('show_online_status', 'show_last_seen')})
    col = get_presence_settings_col()
    col.update_one(
        {'user_id': str(user_id)},
        {'$set': {'user_id': str(user_id), 'settings': current, 'updated_at': datetime.now(timezone.utc).isoformat()}},
        upsert=True
    )
    return current

def user_connected(user_id: str, username: str, channel_name: str) -> dict:
    """
    Registers a new active socket connection for a user.
    Tracks multi-device / multi-tab connections and triggers online transition.
    """
    user_id_str = str(user_id)
    username_clean = username.lower()
    just_came_online = False

    with _lock:
        if user_id_str not in _USER_CONNECTIONS:
            _USER_CONNECTIONS[user_id_str] = {
                'username': username_clean,
                'channels': set(),
            }
        channels = _USER_CONNECTIONS[user_id_str]['channels']
        if len(channels) == 0:
            just_came_online = True
        channels.add(channel_name)
        active_count = len(channels)

    now_iso = datetime.now(timezone.utc).isoformat()
    col = get_presence_col()
    col.update_one(
        {'user_id': user_id_str},
        {
            '$set': {
                'user_id': user_id_str,
                'username': username_clean,
                'is_online': True,
                'connection_count': active_count,
                'updated_at': now_iso,
            }
        },
        upsert=True
    )

    return {
        'is_online': True,
        'just_came_online': just_came_online,
        'connection_count': active_count,
        'username': username_clean,
    }

def user_disconnected(user_id: str, username: str, channel_name: str) -> dict:
    """
    Unregisters a disconnected socket. If active connections reach 0,
    marks the user as OFFLINE and records the last_seen timestamp.
    """
    user_id_str = str(user_id)
    username_clean = username.lower()
    just_went_offline = False
    active_count = 0
    last_seen_iso = None

    with _lock:
        if user_id_str in _USER_CONNECTIONS:
            channels = _USER_CONNECTIONS[user_id_str]['channels']
            channels.discard(channel_name)
            active_count = len(channels)
            if active_count == 0:
                just_went_offline = True
                del _USER_CONNECTIONS[user_id_str]

    col = get_presence_col()
    now_iso = datetime.now(timezone.utc).isoformat()

    if just_went_offline:
        last_seen_iso = now_iso
        col.update_one(
            {'user_id': user_id_str},
            {
                '$set': {
                    'is_online': False,
                    'connection_count': 0,
                    'last_seen': last_seen_iso,
                    'updated_at': now_iso,
                }
            },
            upsert=True
        )
    else:
        col.update_one(
            {'user_id': user_id_str},
            {
                '$set': {
                    'connection_count': active_count,
                    'updated_at': now_iso,
                }
            },
            upsert=True
        )

    return {
        'is_online': not just_went_offline,
        'just_went_offline': just_went_offline,
        'connection_count': active_count,
        'last_seen': last_seen_iso,
        'username': username_clean,
    }

def is_user_online(user_id: str) -> bool:
    with _lock:
        data = _USER_CONNECTIONS.get(str(user_id))
        if data and len(data['channels']) > 0:
            return True
    return False

def get_user_presence(target_user_id: str, target_username: str = None, requester_user=None) -> dict:
    """
    Returns the real-time presence of a user, strictly enforcing privacy settings
    (show_online_status and show_last_seen) and block relationships.
    """
    target_id_str = str(target_user_id)
    username = target_username or ''

    # 1. Check Block relationship
    if requester_user and requester_user.is_authenticated:
        from apps.accounts.models import Block, User
        target_obj = User.objects.filter(id=target_id_str).first()
        if target_obj:
            username = target_obj.username
            if Block.objects.filter(blocker=target_obj, blocked=requester_user).exists() or \
               Block.objects.filter(blocker=requester_user, blocked=target_obj).exists():
                return {
                    'user_id': target_id_str,
                    'username': username,
                    'is_online': False,
                    'last_seen': None,
                    'privacy_masked': True,
                }

    # 2. Privacy settings check
    settings = get_user_presence_settings(target_id_str)
    show_online = settings.get('show_online_status', True)
    show_last_seen = settings.get('show_last_seen', True)

    # 3. Read raw state from in-memory / MongoDB
    col = get_presence_col()
    record = col.find_one({'user_id': target_id_str})

    raw_online = is_user_online(target_id_str)
    raw_last_seen = record.get('last_seen') if record else None

    # Mask according to privacy preferences
    is_online_reported = raw_online if show_online else False
    last_seen_reported = (raw_last_seen if show_last_seen else None) if not is_online_reported else None

    return {
        'user_id': target_id_str,
        'username': username or (record.get('username') if record else ''),
        'is_online': is_online_reported,
        'last_seen': last_seen_reported,
        'privacy_masked': not show_online or not show_last_seen,
    }

def get_all_online_usernames() -> list:
    """Returns list of all usernames currently online that allow show_online_status."""
    with _lock:
        online_user_ids = [uid for uid, data in _USER_CONNECTIONS.items() if len(data['channels']) > 0]
    
    col_settings = get_presence_settings_col()
    hidden_records = col_settings.find({'settings.show_online_status': False})
    hidden_ids = {r['user_id'] for r in hidden_records}

    result = []
    with _lock:
        for uid in online_user_ids:
            if uid not in hidden_ids:
                data = _USER_CONNECTIONS.get(uid)
                if data and data['username']:
                    result.append(data['username'])
    return result

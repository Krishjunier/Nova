import logging
import os
import threading
import time
from datetime import datetime, timezone
from django.conf import settings

logger = logging.getLogger(__name__)

# Connection TTL in seconds (refreshed by 30s heartbeats)
CONNECTION_TTL_SECONDS = 90
# Window after disconnect during which user is shown as "Active recently"
RECENT_ACTIVITY_SECONDS = 300

# In-memory fallback for local dev/test when Redis is unavailable:
# { user_id_str: { 'username': str, 'conns': { channel_name: expiry_epoch }, 'last_seen': str | None } }
_LOCAL_STATE = {}
_LOCAL_SETTINGS = {}
_lock = threading.Lock()
_redis_client = None
_redis_checked = False


def _get_redis():
    global _redis_client, _redis_checked
    if _redis_checked:
        return _redis_client
    _redis_checked = True
    redis_url = os.getenv('REDIS_URL', '')
    if not redis_url:
        cache_loc = getattr(settings, 'CACHES', {}).get('default', {}).get('LOCATION', '')
        if isinstance(cache_loc, str) and cache_loc.startswith('redis'):
            redis_url = cache_loc
    if not redis_url:
        return None
    try:
        import redis
        client = redis.from_url(redis_url, decode_responses=True, socket_connect_timeout=1.5, socket_timeout=1.5)
        client.ping()
        _redis_client = client
        return _redis_client
    except Exception as exc:
        logger.debug("Redis unavailable for PresenceService, using in-memory fallback: %s", exc)
        _redis_client = None
        return None


def get_presence_col():
    from .mongodb_client import get_db
    db = get_db()
    col = db['user_presence']
    col.create_index([('user_id', 1)], unique=True)
    return col


def get_presence_settings_col():
    from .mongodb_client import get_db
    db = get_db()
    col = db['user_presence_settings']
    col.create_index([('user_id', 1)], unique=True)
    return col


def get_user_presence_settings(user_id: str) -> dict:
    user_id_str = str(user_id)
    defaults = {
        'show_online_status': True,
        'show_last_seen': True,
    }
    r = _get_redis()
    if r is not None:
        try:
            raw = r.hgetall(f"presence:settings:{user_id_str}")
            if raw:
                return {
                    'show_online_status': raw.get('show_online_status', '1') == '1',
                    'show_last_seen': raw.get('show_last_seen', '1') == '1',
                }
        except Exception:
            pass
    with _lock:
        if user_id_str in _LOCAL_SETTINGS:
            return {**defaults, **_LOCAL_SETTINGS[user_id_str]}
    try:
        col = get_presence_settings_col()
        doc = col.find_one({'user_id': user_id_str})
        if doc and 'settings' in doc:
            merged = {**defaults, **doc['settings']}
            with _lock:
                _LOCAL_SETTINGS[user_id_str] = merged
            return merged
    except Exception:
        pass
    return defaults


def update_user_presence_settings(user_id: str, new_settings: dict) -> dict:
    user_id_str = str(user_id)
    current = get_user_presence_settings(user_id_str)
    current.update({k: bool(v) for k, v in new_settings.items() if k in ('show_online_status', 'show_last_seen')})
    with _lock:
        _LOCAL_SETTINGS[user_id_str] = dict(current)
    r = _get_redis()
    if r is not None:
        try:
            r.hset(
                f"presence:settings:{user_id_str}",
                mapping={
                    'show_online_status': '1' if current['show_online_status'] else '0',
                    'show_last_seen': '1' if current['show_last_seen'] else '0',
                },
            )
        except Exception:
            pass
    try:
        col = get_presence_settings_col()
        col.update_one(
            {'user_id': user_id_str},
            {'$set': {'user_id': user_id_str, 'settings': current, 'updated_at': datetime.now(timezone.utc).isoformat()}},
            upsert=True,
        )
    except Exception:
        pass
    return current


def _redis_active_count(r, user_id_str: str) -> int:
    set_key = f"presence:conns:{user_id_str}"
    members = r.smembers(set_key) or []
    active = 0
    stale = []
    for ch in members:
        if r.exists(f"presence:conn:{user_id_str}:{ch}"):
            active += 1
        else:
            stale.append(ch)
    if stale:
        r.srem(set_key, *stale)
    return active


def _local_active_count(user_id_str: str) -> int:
    now_ts = time.time()
    entry = _LOCAL_STATE.get(user_id_str)
    if not entry:
        return 0
    conns = entry['conns']
    stale = [ch for ch, exp in conns.items() if exp <= now_ts]
    for ch in stale:
        del conns[ch]
    return len(conns)


def _persist_mongo_presence(user_id_str: str, username_clean: str, is_online: bool, count: int, last_seen_iso: str = None):
    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        col = get_presence_col()
        update_fields = {
            'user_id': user_id_str,
            'username': username_clean,
            'is_online': is_online,
            'connection_count': count,
            'updated_at': now_iso,
        }
        if last_seen_iso is not None:
            update_fields['last_seen'] = last_seen_iso
        col.update_one({'user_id': user_id_str}, {'$set': update_fields}, upsert=True)
    except Exception:
        pass


def user_connected(user_id: str, username: str, channel_name: str) -> dict:
    """Registers or refreshes an active connection for a user (multi-tab/multi-device)."""
    user_id_str = str(user_id)
    username_clean = (username or '').lower()
    r = _get_redis()

    if r is not None:
        try:
            prev_count = _redis_active_count(r, user_id_str)
            r.setex(f"presence:conn:{user_id_str}:{channel_name}", CONNECTION_TTL_SECONDS, '1')
            r.sadd(f"presence:conns:{user_id_str}", channel_name)
            r.expire(f"presence:conns:{user_id_str}", CONNECTION_TTL_SECONDS * 2)
            if username_clean:
                r.setex(f"presence:uname:{user_id_str}", CONNECTION_TTL_SECONDS * 2, username_clean)
            active_count = _redis_active_count(r, user_id_str)
            just_came_online = prev_count == 0 and active_count > 0
        except Exception:
            r = None

    if r is None:
        with _lock:
            prev_count = _local_active_count(user_id_str)
            entry = _LOCAL_STATE.setdefault(user_id_str, {
                'username': username_clean,
                'conns': {},
                'last_seen': None,
            })
            entry['username'] = username_clean
            entry['conns'][channel_name] = time.time() + CONNECTION_TTL_SECONDS
            active_count = len(entry['conns'])
            just_came_online = prev_count == 0 and active_count > 0

    _persist_mongo_presence(user_id_str, username_clean, True, active_count)
    return {
        'status': 'online',
        'is_online': True,
        'just_came_online': just_came_online,
        'connection_count': active_count,
        'username': username_clean,
    }


def refresh_presence(user_id: str, username: str, channel_name: str) -> dict:
    """Refreshes TTL for an active tab/socket heartbeat."""
    return user_connected(user_id, username, channel_name)


def user_disconnected(user_id: str, username: str, channel_name: str) -> dict:
    """
    Unregisters a disconnected socket/tab. Only transitions user out of ONLINE
    when remaining active connections across all tabs/devices reach 0.
    """
    user_id_str = str(user_id)
    username_clean = (username or '').lower()
    now_iso = datetime.now(timezone.utc).isoformat()
    r = _get_redis()
    active_count = 0

    if r is not None:
        try:
            r.delete(f"presence:conn:{user_id_str}:{channel_name}")
            r.srem(f"presence:conns:{user_id_str}", channel_name)
            active_count = _redis_active_count(r, user_id_str)
            if active_count == 0:
                r.set(f"presence:last_seen:{user_id_str}", now_iso)
        except Exception:
            r = None

    if r is None:
        with _lock:
            entry = _LOCAL_STATE.get(user_id_str)
            if entry:
                entry['conns'].pop(channel_name, None)
                active_count = _local_active_count(user_id_str)
                if active_count == 0:
                    entry['last_seen'] = now_iso

    just_went_offline = active_count == 0
    last_seen_iso = now_iso if just_went_offline else None
    _persist_mongo_presence(
        user_id_str,
        username_clean,
        not just_went_offline,
        active_count,
        last_seen_iso=last_seen_iso,
    )
    return {
        'status': 'online' if not just_went_offline else 'active_recently',
        'is_online': not just_went_offline,
        'just_went_offline': just_went_offline,
        'connection_count': active_count,
        'last_seen': last_seen_iso,
        'username': username_clean,
    }


def is_user_online(user_id: str) -> bool:
    """Returns True if the user (by canonical UUID) has >= 1 active unexpired connection."""
    user_id_str = str(user_id)
    r = _get_redis()
    if r is not None:
        try:
            return _redis_active_count(r, user_id_str) > 0
        except Exception:
            pass
    with _lock:
        return _local_active_count(user_id_str) > 0


def _get_raw_last_seen(user_id_str: str) -> str | None:
    r = _get_redis()
    if r is not None:
        try:
            val = r.get(f"presence:last_seen:{user_id_str}")
            if val:
                return val
        except Exception:
            pass
    with _lock:
        entry = _LOCAL_STATE.get(user_id_str)
        if entry and entry.get('last_seen'):
            return entry['last_seen']
    try:
        col = get_presence_col()
        record = col.find_one({'user_id': user_id_str})
        if record:
            return record.get('last_seen')
    except Exception:
        pass
    return None


def get_user_presence(target_user_id: str, target_username: str = None, requester_user=None) -> dict:
    """
    Authoritative presence lookup returning:
    - status: 'online' | 'active_recently' | 'offline'
    - is_online: bool
    - active_recently: bool
    - last_seen: ISO timestamp | None
    - privacy_masked: bool
    """
    target_id_str = str(target_user_id)

    if requester_user and requester_user.is_authenticated:
        try:
            from apps.accounts.models import Block
            is_blocked = Block.objects.filter(blocker=requester_user, blocked_id=target_user_id).exists() or \
                         Block.objects.filter(blocker_id=target_user_id, blocked=requester_user).exists()
            if is_blocked:
                return {
                    'user_id': target_id_str,
                    'username': target_username,
                    'status': 'offline',
                    'is_online': False,
                    'active_recently': False,
                    'last_seen': None,
                    'privacy_masked': True,
                }
        except Exception:
            pass

    privacy = get_user_presence_settings(target_id_str)
    show_online = privacy.get('show_online_status', True)
    show_last_seen = privacy.get('show_last_seen', True)

    raw_online = is_user_online(target_id_str)
    raw_last_seen = _get_raw_last_seen(target_id_str)

    is_online_reported = raw_online if show_online else False
    last_seen_reported = (raw_last_seen if show_last_seen else None) if not is_online_reported else None

    active_recently = False
    if not is_online_reported and last_seen_reported:
        try:
            dt = datetime.fromisoformat(last_seen_reported.replace('Z', '+00:00'))
            age_seconds = (datetime.now(timezone.utc) - dt).total_seconds()
            if 0 <= age_seconds <= RECENT_ACTIVITY_SECONDS:
                active_recently = True
        except Exception:
            pass

    status_label = 'online' if is_online_reported else ('active_recently' if active_recently else 'offline')

    return {
        'user_id': target_id_str,
        'username': target_username,
        'status': status_label,
        'is_online': is_online_reported,
        'active_recently': active_recently,
        'last_seen': last_seen_reported,
        'privacy_masked': not show_online or not show_last_seen,
    }


def get_all_online_usernames() -> list[str]:
    """Returns currently online lowercase usernames (respecting show_online_status)."""
    usernames = []
    r = _get_redis()
    if r is not None:
        try:
            for key in r.scan_iter(match="presence:conns:*", count=100):
                uid = key.split("presence:conns:", 1)[-1]
                if _redis_active_count(r, uid) > 0:
                    settings_doc = get_user_presence_settings(uid)
                    if settings_doc.get('show_online_status', True):
                        uname = r.get(f"presence:uname:{uid}")
                        if uname:
                            usernames.append(uname)
            return sorted(set(usernames))
        except Exception:
            pass

    with _lock:
        for uid, entry in list(_LOCAL_STATE.items()):
            if _local_active_count(uid) > 0:
                if get_user_presence_settings(uid).get('show_online_status', True):
                    if entry.get('username'):
                        usernames.append(entry['username'])
    return sorted(set(usernames))


def clear_all_presence():
    """Utility for tests to reset in-memory presence state."""
    with _lock:
        _LOCAL_STATE.clear()
        _LOCAL_SETTINGS.clear()

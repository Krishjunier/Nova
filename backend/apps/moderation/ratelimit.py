"""
NOVA 2.6 — Sliding-Window API Rate Limiter
==========================================
Prevents automated spam, rapid-fire posting, and reporting abuse.
Uses Django cache (Redis in production, local memory in dev) with a thread-safe lock.
"""

import time
import threading
from django.core.cache import cache

_LOCK = threading.Lock()


def check_rate_limit(scope: str, identifier: str, limit: int, window_seconds: int) -> tuple:
    """
    Checks if `identifier` has exceeded `limit` actions in `window_seconds` for `scope`.
    Returns (allowed: bool, remaining: int, retry_after_seconds: int).
    """
    key = f"rl:{scope}:{identifier}"
    now = time.time()
    cutoff = now - window_seconds

    with _LOCK:
        timestamps = cache.get(key) or []
        # Prune expired entries outside sliding window
        valid = [ts for ts in timestamps if ts > cutoff]

        if len(valid) >= limit:
            oldest = valid[0]
            retry_after = max(1, int(oldest + window_seconds - now))
            return False, 0, retry_after

        valid.append(now)
        cache.set(key, valid, timeout=window_seconds + 5)
        return True, max(0, limit - len(valid)), 0

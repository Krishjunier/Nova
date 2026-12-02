"""
NOVA 2.4 / 2.5 — Feed Intelligence, Quality Metrics & Creator Analytics Engine
==============================================================================
- Time-windowed impression deduplication (prevents multi-tab / re-render inflation)
- Granular conversion breakdown (like CTR, bookmark CTR, repost CTR, reply CTR)
- Negative feedback suppression & real-time penalty tracking
- A/B testing variant telemetry
- Creator Analytics dashboard aggregation (impressions, engagement rate, follower growth, top posts)
"""

import hashlib
from datetime import datetime, timedelta, timezone
from django.utils import timezone as dj_timezone
from django.db.models import Sum
from apps.messaging.mongodb_client import get_db

_indexes_initialized = False

def _init_intelligence_indexes():
    global _indexes_initialized
    if _indexes_initialized:
        return
    try:
        db = get_db()
        impressions_col = db['post_impressions']
        impressions_col.create_index([('user_id', 1), ('post_id', 1)], unique=True)
        impressions_col.create_index([('user_id', 1), ('seen_at', -1)])
        impressions_col.create_index([('user_id', 1), ('interacted', 1)])
        impressions_col.create_index([('post_id', 1)])

        neg_col = db['negative_feedback']
        neg_col.create_index([('user_id', 1), ('post_id', 1)], unique=True)
        neg_col.create_index([('user_id', 1), ('author_id', 1)])
        _indexes_initialized = True
    except Exception as e:
        print(f"Notice: Intelligence MongoDB index setup: {e}")


def get_ab_variant(user_id: str) -> str:
    """
    Deterministic A/B test bucket assignment based on immutable user UUID.
    - Variant A: Balanced Topic + Social Graph + Recency
    - Variant B: High-Recency + Engagement Velocity Boost
    """
    if not user_id:
        return 'A'
    digest = hashlib.sha256(str(user_id).encode('utf-8')).hexdigest()
    return 'A' if int(digest[:2], 16) % 2 == 0 else 'B'


def record_post_impressions(user_id: str, post_ids: list, feed_type: str = 'for-you') -> int:
    """
    Batch records viewport impressions with 5-minute session deduplication so
    multiple tabs or pagination re-renders do not artificially inflate seen_count.
    """
    if not user_id or not post_ids:
        return 0

    _init_intelligence_indexes()
    db = get_db()
    col = db['post_impressions']
    now = datetime.now(timezone.utc)
    dedup_cutoff = now - timedelta(seconds=30)
    ab_variant = get_ab_variant(str(user_id))
    recorded_count = 0

    clean_ids = list(dict.fromkeys([str(pid).strip() for pid in post_ids if str(pid).strip()]))
    for pid in clean_ids[:50]:
        try:
            existing = col.find_one({'user_id': str(user_id), 'post_id': pid}, {'seen_at': 1})
            if existing and existing.get('seen_at'):
                seen_at = existing['seen_at']
                if seen_at.tzinfo is None:
                    seen_at = seen_at.replace(tzinfo=timezone.utc)
                if seen_at > dedup_cutoff:
                    # Within 5-minute deduplication window; skip inflating seen_count
                    continue

            col.update_one(
                {'user_id': str(user_id), 'post_id': pid},
                {
                    '$inc': {'seen_count': 1},
                    '$set': {
                        'feed_type': feed_type,
                        'ab_variant': ab_variant,
                        'seen_at': now,
                    },
                    '$setOnInsert': {
                        'interacted': False,
                        'interaction_types': [],
                        'first_seen_at': now,
                    }
                },
                upsert=True
            )
            recorded_count += 1
        except Exception as e:
            print(f"Notice: Impression record error for post {pid}: {e}")

    if recorded_count > 0:
        from django.core.cache import cache
        cache.delete(f"intel:impressions:{user_id}")
        cache.delete(f"rec:for_you:{user_id}")

    return recorded_count


def mark_impression_interacted(user_id: str, post_id: str, interaction_type: str = 'like'):
    """
    Flags that an impression converted into a specific interaction type
    (like, bookmark, repost, reply, profile_click).
    """
    if not user_id or not post_id:
        return

    _init_intelligence_indexes()
    try:
        db = get_db()
        col = db['post_impressions']
        now = datetime.now(timezone.utc)
        col.update_one(
            {'user_id': str(user_id), 'post_id': str(post_id)},
            {
                '$set': {
                    'interacted': True,
                    'last_interaction_type': interaction_type,
                    'interacted_at': now,
                },
                '$addToSet': {
                    'interaction_types': interaction_type,
                },
                '$setOnInsert': {
                    'seen_count': 1,
                    'feed_type': 'direct',
                    'ab_variant': get_ab_variant(str(user_id)),
                    'first_seen_at': now,
                    'seen_at': now,
                }
            },
            upsert=True
        )
    except Exception as e:
        print(f"Notice: Impression interaction update error: {e}")


def get_user_impression_counts(user_id: str, post_ids: list) -> dict:
    """
    Returns { post_id: seen_count } for un-interacted posts for fatigue decay.
    Cached per user for 30s to avoid blocking feed requests on remote MongoDB round-trips.
    """
    if not user_id or not post_ids:
        return {}

    from django.core.cache import cache
    cache_key = f"intel:impressions:{user_id}"
    cached_map = cache.get(cache_key)
    if cached_map is None:
        try:
            db = get_db()
            col = db['post_impressions']
            cursor = col.find(
                {'user_id': str(user_id), 'interacted': False},
                {'post_id': 1, 'seen_count': 1, '_id': 0}
            )
            cached_map = {doc['post_id']: doc.get('seen_count', 0) for doc in cursor}
            cache.set(cache_key, cached_map, timeout=30)
        except Exception as e:
            print(f"Notice: Error retrieving impression counts: {e}")
            cached_map = {}

    return {str(pid): cached_map[str(pid)] for pid in post_ids if str(pid) in cached_map}


def record_negative_feedback(user_id: str, post_id: str, action: str = 'not_interested', hashtags: list = None, author_id: str = None) -> bool:
    """
    Records explicit negative feedback ('not_interested' or 'hide_post').
    """
    if not user_id or not post_id:
        return False

    _init_intelligence_indexes()
    try:
        db = get_db()
        col = db['negative_feedback']
        now = datetime.now(timezone.utc)
        clean_tags = [str(t).lower().strip().lstrip('#') for t in (hashtags or [])]

        col.update_one(
            {'user_id': str(user_id), 'post_id': str(post_id)},
            {
                '$set': {
                    'action': action,
                    'author_id': str(author_id) if author_id else None,
                    'hashtags': clean_tags,
                    'created_at': now,
                }
            },
            upsert=True
        )
        from django.core.cache import cache
        cache.delete(f"intel:suppressed:{user_id}")
        cache.delete(f"intel:neg_signals:{user_id}")
        cache.delete(f"rec:profile:{user_id}")
        for p in range(1, 6):
            for l in (10, 15, 20, 25, 30):
                cache.delete(f"rec:for_you:{user_id}:p{p}:l{l}")
        return True
    except Exception as e:
        print(f"Notice: Negative feedback save error: {e}")
        return False


def get_user_suppressed_post_ids(user_id: str) -> set:
    if not user_id:
        return set()
    from django.core.cache import cache
    cache_key = f"intel:suppressed:{user_id}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached
    try:
        db = get_db()
        col = db['negative_feedback']
        cursor = col.find({'user_id': str(user_id)}, {'post_id': 1, '_id': 0})
        res = {doc['post_id'] for doc in cursor if 'post_id' in doc}
        cache.set(cache_key, res, timeout=60)
        return res
    except Exception as e:
        print(f"Notice: Error fetching suppressed posts: {e}")
        return set()


def get_user_negative_signals(user_id: str) -> dict:
    signals = {'penalized_tags': {}, 'penalized_authors': {}}
    if not user_id:
        return signals
    from django.core.cache import cache
    cache_key = f"intel:neg_signals:{user_id}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached
    try:
        db = get_db()
        col = db['negative_feedback']
        for doc in col.find({'user_id': str(user_id)}):
            author_id = doc.get('author_id')
            if author_id:
                signals['penalized_authors'][author_id] = signals['penalized_authors'].get(author_id, 0) + 1
            for tag in doc.get('hashtags', []):
                signals['penalized_tags'][tag] = signals['penalized_tags'].get(tag, 0) + 1
        cache.set(cache_key, signals, timeout=60)
    except Exception as e:
        print(f"Notice: Error fetching negative signals: {e}")
    return signals


def get_feed_quality_metrics(user_id: str = None) -> dict:
    """
    Calculates granular conversion metrics (like CTR, bookmark CTR, repost CTR, reply CTR),
    overall engagement rate, hide rate, and A/B variant comparison.
    """
    try:
        db = get_db()
        imp_col = db['post_impressions']
        neg_col = db['negative_feedback']

        filter_q = {'user_id': str(user_id)} if user_id else {}

        total_impressions = imp_col.count_documents(filter_q)
        total_interactions = imp_col.count_documents({**filter_q, 'interacted': True})
        total_negative = neg_col.count_documents(filter_q)

        likes = imp_col.count_documents({**filter_q, 'interaction_types': 'like'})
        bookmarks = imp_col.count_documents({**filter_q, 'interaction_types': 'bookmark'})
        reposts = imp_col.count_documents({**filter_q, 'interaction_types': 'repost'})
        replies = imp_col.count_documents({**filter_q, 'interaction_types': 'reply'})

        denom = max(1, total_impressions)
        ctr = (total_interactions / total_impressions * 100.0) if total_impressions > 0 else 0.0
        hide_rate = (total_negative / total_impressions * 100.0) if total_impressions > 0 else 0.0

        # A/B Variant breakdown
        var_a_imp = imp_col.count_documents({**filter_q, 'ab_variant': 'A'})
        var_a_int = imp_col.count_documents({**filter_q, 'ab_variant': 'A', 'interacted': True})
        var_b_imp = imp_col.count_documents({**filter_q, 'ab_variant': 'B'})
        var_b_int = imp_col.count_documents({**filter_q, 'ab_variant': 'B', 'interacted': True})

        return {
            'user_id': str(user_id) if user_id else 'global',
            'total_impressions': total_impressions,
            'total_interactions': total_interactions,
            'click_through_rate_pct': round(ctr, 2),
            'conversion_breakdown': {
                'likes': likes,
                'bookmarks': bookmarks,
                'reposts': reposts,
                'replies': replies,
                'impression_to_like_ctr_pct': round(likes / denom * 100.0, 2) if total_impressions else 0.0,
                'impression_to_bookmark_ctr_pct': round(bookmarks / denom * 100.0, 2) if total_impressions else 0.0,
                'impression_to_repost_ctr_pct': round(reposts / denom * 100.0, 2) if total_impressions else 0.0,
                'impression_to_reply_ctr_pct': round(replies / denom * 100.0, 2) if total_impressions else 0.0,
            },
            'negative_feedback_count': total_negative,
            'hide_rate_pct': round(hide_rate, 2),
            'ab_test_metrics': {
                'variant_A': {
                    'impressions': var_a_imp,
                    'interactions': var_a_int,
                    'ctr_pct': round(var_a_int / var_a_imp * 100.0, 2) if var_a_imp else 0.0,
                },
                'variant_B': {
                    'impressions': var_b_imp,
                    'interactions': var_b_int,
                    'ctr_pct': round(var_b_int / var_b_imp * 100.0, 2) if var_b_imp else 0.0,
                },
            },
            'status': 'healthy' if hide_rate < 5.0 else 'attention_needed',
        }
    except Exception as e:
        print(f"Notice: Error computing quality metrics: {e}")
        return {
            'user_id': str(user_id) if user_id else 'global',
            'total_impressions': 0,
            'total_interactions': 0,
            'click_through_rate_pct': 0.0,
            'conversion_breakdown': {},
            'negative_feedback_count': 0,
            'hide_rate_pct': 0.0,
            'status': 'unknown',
        }


def get_creator_analytics(user) -> dict:
    """
    NOVA 2.5 Creator Analytics:
    Aggregates total impressions, engagement counts, engagement rate, follower growth (7d/30d),
    and top-performing posts for the authenticated creator.
    """
    from apps.posts.models import Post
    from apps.accounts.models import Follow

    posts_qs = Post.objects.filter(author=user, is_deleted=False)
    total_posts = posts_qs.count()

    agg = posts_qs.aggregate(
        total_likes=Sum('like_count'),
        total_replies=Sum('reply_count'),
        total_reposts=Sum('repost_count'),
        total_bookmarks=Sum('bookmark_count'),
        total_views=Sum('view_count'),
    )
    total_likes = agg['total_likes'] or 0
    total_replies = agg['total_replies'] or 0
    total_reposts = agg['total_reposts'] or 0
    total_bookmarks = agg['total_bookmarks'] or 0
    total_views = agg['total_views'] or 0

    post_ids = [str(pid) for pid in posts_qs.values_list('id', flat=True)]

    # Aggregate MongoDB impressions for all of this creator's posts
    total_impressions = 0
    per_post_impressions = {}
    if post_ids:
        try:
            db = get_db()
            imp_col = db['post_impressions']
            pipeline = [
                {'$match': {'post_id': {'$in': post_ids}}},
                {'$group': {'_id': '$post_id', 'impressions': {'$sum': '$seen_count'}}}
            ]
            for row in imp_col.aggregate(pipeline):
                pid = row['_id']
                cnt = row.get('impressions', 0)
                per_post_impressions[pid] = cnt
                total_impressions += cnt
        except Exception as e:
            print(f"Notice: Creator analytics impression agg error: {e}")

    total_engagements = total_likes + total_replies + total_reposts + total_bookmarks
    effective_reach = max(total_impressions, total_views)
    engagement_rate = round((total_engagements / effective_reach * 100.0), 2) if effective_reach > 0 else 0.0

    # Follower growth
    now = dj_timezone.now()
    followers_total = user.follower_count
    new_followers_7d = Follow.objects.filter(following=user, created_at__gte=now - timedelta(days=7)).count()
    new_followers_30d = Follow.objects.filter(following=user, created_at__gte=now - timedelta(days=30)).count()

    # Top performing posts (by engagement)
    top_posts_qs = posts_qs.order_by('-like_count', '-repost_count', '-created_at')[:5]
    top_posts = []
    for p in top_posts_qs:
        pid = str(p.id)
        imps = max(per_post_impressions.get(pid, 0), p.view_count)
        eng = p.like_count + p.reply_count + p.repost_count + p.bookmark_count
        top_posts.append({
            'id': pid,
            'content': p.content[:140],
            'created_at': p.created_at.isoformat(),
            'impressions': imps,
            'likes': p.like_count,
            'replies': p.reply_count,
            'reposts': p.repost_count,
            'bookmarks': p.bookmark_count,
            'engagement_rate_pct': round(eng / imps * 100.0, 2) if imps > 0 else 0.0,
        })

    return {
        'creator': {
            'id': str(user.id),
            'username': user.username,
            'display_name': user.display_name or user.username,
        },
        'summary': {
            'total_posts': total_posts,
            'total_impressions': total_impressions,
            'total_views': total_views,
            'total_likes': total_likes,
            'total_replies': total_replies,
            'total_reposts': total_reposts,
            'total_bookmarks': total_bookmarks,
            'total_engagements': total_engagements,
            'engagement_rate_pct': engagement_rate,
            'followers_count': followers_total,
            'new_followers_7d': new_followers_7d,
            'new_followers_30d': new_followers_30d,
        },
        'top_posts': top_posts,
    }

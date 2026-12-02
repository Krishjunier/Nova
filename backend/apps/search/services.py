import uuid
from datetime import datetime, timezone
from django.db.models import Q, F, Case, When, Value, IntegerField
from apps.accounts.models import User, Follow
from apps.posts.models import Post, Hashtag
from apps.messaging.mongodb_client import get_db

def get_search_history_col():
    db = get_db()
    col = db['search_history']
    try:
        col.create_index([('user_id', 1), ('created_at', -1)])
        col.create_index([('user_id', 1), ('query', 1)])
    except Exception:
        pass
    return col

# ==========================================
# 1. SEARCH HISTORY (MongoDB Atlas)
# ==========================================

def save_user_search(user_id: str, query: str, search_type: str = 'top'):
    clean_query = query.strip()
    if not clean_query:
        return
    col = get_search_history_col()
    now_iso = datetime.now(timezone.utc).isoformat()
    doc_id = str(uuid.uuid4())
    col.update_one(
        {'user_id': str(user_id), 'query': clean_query.lower()},
        {
            '$set': {
                'id': doc_id,
                'user_id': str(user_id),
                'query': clean_query,
                'query_lower': clean_query.lower(),
                'search_type': search_type,
                'created_at': now_iso,
            }
        },
        upsert=True
    )

def get_user_search_history(user_id: str, limit: int = 10) -> list:
    col = get_search_history_col()
    cursor = col.find({'user_id': str(user_id)}).sort('created_at', -1).limit(limit)
    items = []
    for doc in cursor:
        items.append({
            'id': doc.get('id', str(doc.get('_id'))),
            'query': doc.get('query', ''),
            'search_type': doc.get('search_type', 'top'),
            'created_at': doc.get('created_at'),
        })
    return items

def delete_user_search_item(user_id: str, item_id_or_query: str):
    col = get_search_history_col()
    col.delete_many({
        'user_id': str(user_id),
        '$or': [
            {'id': item_id_or_query},
            {'query_lower': item_id_or_query.lower()}
        ]
    })

def clear_user_search_history(user_id: str):
    col = get_search_history_col()
    col.delete_many({'user_id': str(user_id)})

# ==========================================
# 2. PEOPLE SEARCH & RANKING ENGINE
# ==========================================

def search_users_ranked(query: str, current_user=None, verified_only: bool = False, limit: int = 20):
    clean_q = query.strip()
    if not clean_q:
        return []

    qs = User.objects.filter(is_active=True).filter(
        Q(username__icontains=clean_q) |
        Q(display_name__icontains=clean_q) |
        Q(bio__icontains=clean_q)
    )

    if verified_only:
        qs = qs.filter(is_verified=True)

    if current_user and current_user.is_authenticated:
        from apps.accounts.models import Block
        blocked_by_user = Block.objects.filter(blocker=current_user).values_list('blocked_id', flat=True)
        users_who_blocked = Block.objects.filter(blocked=current_user).values_list('blocker_id', flat=True)
        qs = qs.exclude(id__in=blocked_by_user).exclude(id__in=users_who_blocked)

    # Relevancy scoring:
    # 3 = Exact username match
    # 2 = Username starts with query
    # 1 = Display name starts with query
    # 0 = Substring match in bio/name
    qs = qs.annotate(
        relevance=Case(
            When(username__iexact=clean_q, then=Value(3)),
            When(username__istartswith=clean_q, then=Value(2)),
            When(display_name__istartswith=clean_q, then=Value(1)),
            default=Value(0),
            output_field=IntegerField()
        )
    ).order_by('-relevance', '-follower_count', 'username')[:limit]

    return qs

# ==========================================
# 3. POST SEARCH & HASHTAG DISCOVERY
# ==========================================

def search_posts_ranked(
    query: str,
    search_type: str = 'top',
    has_media: bool = False,
    media_type: str = None,
    from_user: str = None,
    current_user=None,
    limit: int = 25
):
    from apps.posts.privacy import filter_visible_posts
    clean_q = query.strip()
    clean_tag = clean_q.lstrip('#')

    qs = Post.objects.filter(
        is_deleted=False,
    ).select_related('author', 'original_post').prefetch_related('media', 'hashtags')
    qs = filter_visible_posts(qs, current_user)

    # Content or Hashtag query
    if clean_q.startswith('#'):
        qs = qs.filter(hashtags__name__iexact=clean_tag)
    else:
        qs = qs.filter(
            Q(content__icontains=clean_q) |
            Q(hashtags__name__icontains=clean_tag)
        )

    if has_media or search_type == 'media':
        qs = qs.filter(media__isnull=False).distinct()

    if media_type:
        qs = qs.filter(media__media_type=media_type).distinct()

    if from_user:
        qs = qs.filter(author__username__iexact=from_user)

    # Ranking
    if search_type == 'latest':
        qs = qs.order_by('-created_at')
    else:
        # Default 'top' engagement scoring
        qs = qs.annotate(
            score=F('like_count') * 2 + F('repost_count') * 3 + F('reply_count') + F('view_count') * 0.05
        ).order_by('-score', '-created_at')

    return qs[:limit]

def search_hashtags_ranked(query: str, limit: int = 15):
    clean_tag = query.strip().lstrip('#')
    return Hashtag.objects.filter(name__icontains=clean_tag).order_by('-post_count')[:limit]

def get_trending_topics(limit: int = 10, window_hours: int = 72) -> list:
    """
    Calculates trending hashtags using recent post velocity, unique participating
    creators, and engagement within a rolling time window.
    """
    from django.utils import timezone
    from datetime import timedelta
    from django.db.models import Count, Sum

    now = timezone.now()
    window_start = now - timedelta(hours=window_hours)

    recent_qs = Hashtag.objects.filter(
        posts__created_at__gte=window_start,
        posts__is_deleted=False,
        posts__visibility='public',
        posts__author__is_private=False,
        posts__author__is_active=True
    ).annotate(
        recent_posts=Count('posts', distinct=True),
        unique_authors=Count('posts__author', distinct=True),
        recent_likes=Sum('posts__like_count'),
        recent_reposts=Sum('posts__repost_count'),
        recent_replies=Sum('posts__reply_count'),
    ).annotate(
        velocity_score=F('recent_posts') * 3 + F('unique_authors') * 2 + (
            F('recent_likes') + F('recent_reposts') * 2 + F('recent_replies')
        )
    ).order_by('-velocity_score', '-recent_posts')[:limit]

    tags = list(recent_qs)
    # If recent activity is sparse, augment with top overall tags
    if len(tags) < limit:
        existing_ids = [t.id for t in tags]
        fallback_tags = Hashtag.objects.filter(post_count__gt=0).exclude(
            id__in=existing_ids
        ).order_by('-post_count')[:limit - len(tags)]
        tags.extend(fallback_tags)

    results = []
    categories = ['Technology', 'Entertainment', 'Sports', 'Science', 'World News', 'Design', 'Finance', 'AI']
    for idx, tag in enumerate(tags[:limit]):
        cat = categories[idx % len(categories)]
        count = getattr(tag, 'recent_posts', tag.post_count) or tag.post_count
        count_str = f"{count} Posts" if count < 1000 else f"{count/1000:.1f}K Posts"
        results.append({
            'id': str(tag.id),
            'name': tag.name,
            'hashtag': f"#{tag.name}",
            'category': cat,
            'post_count': count,
            'formatted_count': count_str,
            'posts_count_formatted': count_str,
            'velocity_score': getattr(tag, 'velocity_score', 0),
        })
    return results

def get_smart_user_suggestions(current_user=None, limit: int = 6):
    qs = User.objects.filter(is_active=True)
    if current_user and current_user.is_authenticated:
        from apps.accounts.models import Block
        following_ids = Follow.objects.filter(follower=current_user).values_list('following_id', flat=True)
        blocked_by_user = Block.objects.filter(blocker=current_user).values_list('blocked_id', flat=True)
        users_who_blocked = Block.objects.filter(blocked=current_user).values_list('blocker_id', flat=True)

        excluded_ids = set(following_ids).union(set(blocked_by_user)).union(set(users_who_blocked))
        excluded_ids.add(current_user.id)
        qs = qs.exclude(id__in=excluded_ids)
    return qs.order_by('-is_verified', '-follower_count', '-date_joined')[:limit]

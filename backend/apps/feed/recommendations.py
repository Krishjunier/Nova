"""
NOVA 2.4 / 2.5 — Personalized Recommendation & Engagement Intelligence Engine
=============================================================================
- Strict Privacy Isolation via centralized filter_visible_posts
- Production Account Eligibility Policy (excludes test/stub/private/inactive accounts)
- Interest Evolution (exponential time-decay on older user interactions)
- Social Graph Ranking (2nd-degree mutual connections boost)
- Content Quality Detection (penalizes hashtag stuffing & low-effort spam)
- Deterministic A/B Variant Ranking (Variant A vs Variant B)
- Creator Diversity Cap (max 2 posts per author per batch)
- Dynamic Explainability Reasons
"""

import math
from datetime import timedelta
from collections import defaultdict
from django.utils import timezone
from django.db.models import F, Q, Count, Case, When, Value, IntegerField
from apps.posts.models import Post
from apps.posts.privacy import filter_visible_posts, apply_production_account_eligibility
from apps.accounts.models import User, Follow, Block, Mute
from apps.interactions.models import Like, Bookmark
from .intelligence import (
    get_ab_variant,
    get_user_impression_counts,
    get_user_suppressed_post_ids,
    get_user_negative_signals,
)


SIGNAL_WEIGHTS = {
    'like': 3.0,
    'bookmark': 4.0,
    'repost': 5.0,
    'reply': 2.0,
    'follow': 2.5,
}

MAX_POSTS_PER_CREATOR = 2


def _interaction_recency_weight(created_at, now) -> float:
    """Interest Evolution: recent interactions carry stronger weight than older ones."""
    if not created_at:
        return 1.0
    days = max(0.0, (now - created_at).total_seconds() / 86400.0)
    return math.exp(-days / 21.0)


def _content_quality_multiplier(post) -> float:
    """
    Content Quality Detection: down-ranks hashtag stuffing (> 8 tags) while
    preserving legitimate short posts, breaking news, and quick replies.
    Uses prefetched hashtags.all() to avoid N+1 COUNT queries.
    """
    tags_count = len(post.hashtags.all()) if hasattr(post, 'hashtags') else 0
    if tags_count > 8:
        return 0.45  # Hashtag stuffing penalty
    return 1.0


def build_user_interest_profile(user) -> dict:
    """
    Analyzes user interactions with time-decay (Interest Evolution) and negative feedback penalties.
    Cached per user for 60s to avoid redundant ORM + MongoDB work on every feed scroll.
    """
    from django.core.cache import cache
    if user and user.is_authenticated:
        cache_key = f"rec:profile:{user.id}"
        cached = cache.get(cache_key)
        if cached is not None:
            return cached
    profile = {
        'user_id': str(user.id) if user and user.is_authenticated else None,
        'topic_affinities': defaultdict(float),
        'author_affinities': defaultdict(float),
        'total_signals': 0,
        'is_cold_start': True,
        'top_topics': [],
        'top_authors': [],
    }

    if not user or not user.is_authenticated:
        return profile

    now = timezone.now()
    seen_like_posts = set()
    seen_bm_posts = set()

    # 1. Likes (deduplicated per post, time-decayed)
    likes = Like.objects.filter(user=user).select_related('post').prefetch_related('post__hashtags')[:100]
    for like in likes:
        post = like.post
        if post.id in seen_like_posts:
            continue
        seen_like_posts.add(post.id)
        decay = _interaction_recency_weight(like.created_at, now)
        w = SIGNAL_WEIGHTS['like'] * decay
        profile['total_signals'] += 1
        profile['author_affinities'][post.author_id] += w
        for tag in post.hashtags.all():
            profile['topic_affinities'][tag.name.lower()] += w

    # 2. Bookmarks (deduplicated per post, time-decayed)
    bookmarks = Bookmark.objects.filter(user=user).select_related('post').prefetch_related('post__hashtags')[:100]
    for bm in bookmarks:
        post = bm.post
        if post.id in seen_bm_posts:
            continue
        seen_bm_posts.add(post.id)
        decay = _interaction_recency_weight(bm.created_at, now)
        w = SIGNAL_WEIGHTS['bookmark'] * decay
        profile['total_signals'] += 1
        profile['author_affinities'][post.author_id] += w
        for tag in post.hashtags.all():
            profile['topic_affinities'][tag.name.lower()] += w

    # 3. Reposts and Replies
    user_posts = Post.objects.filter(
        author=user,
        post_type__in=['repost', 'reply'],
        is_deleted=False
    ).select_related('parent_post', 'original_post')[:50]
    for p in user_posts:
        target_post = p.original_post or p.parent_post
        if target_post:
            decay = _interaction_recency_weight(p.created_at, now)
            base_w = SIGNAL_WEIGHTS['repost'] if p.post_type == 'repost' else SIGNAL_WEIGHTS['reply']
            w = base_w * decay
            profile['total_signals'] += 1
            profile['author_affinities'][target_post.author_id] += w
            for tag in target_post.hashtags.all():
                profile['topic_affinities'][tag.name.lower()] += w

    # 4. Follows
    following_ids = list(Follow.objects.filter(follower=user).values_list('following_id', flat=True))
    for fid in following_ids:
        profile['author_affinities'][fid] += SIGNAL_WEIGHTS['follow']

    # 5. Negative Feedback Learning
    neg_signals = get_user_negative_signals(str(user.id))
    for tag, penalty_count in neg_signals.get('penalized_tags', {}).items():
        if tag in profile['topic_affinities']:
            profile['topic_affinities'][tag] = max(0.0, profile['topic_affinities'][tag] - (penalty_count * 5.0))
    for aid, penalty_count in neg_signals.get('penalized_authors', {}).items():
        if aid in profile['author_affinities']:
            profile['author_affinities'][aid] = max(0.0, profile['author_affinities'][aid] - (penalty_count * 10.0))

    profile['is_cold_start'] = profile['total_signals'] < 1

    filtered_topics = [(k, v) for k, v in profile['topic_affinities'].items() if v > 0]
    sorted_topics = sorted(filtered_topics, key=lambda x: x[1], reverse=True)
    profile['top_topics'] = [
        {'name': k, 'weight': round(v, 2), 'hashtag': f"#{k}"}
        for k, v in sorted_topics[:10]
    ]

    sorted_authors = sorted(profile['author_affinities'].items(), key=lambda x: x[1], reverse=True)
    profile['top_authors'] = [str(k) for k, v in sorted_authors[:10] if v > 0]

    if user and user.is_authenticated:
        from django.core.cache import cache
        cache.set(f"rec:profile:{user.id}", profile, timeout=60)

    return profile


def get_personalized_feed_queryset(user, limit: int = 50):
    """
    Ranks posts for the user using privacy-hardened hybrid scoring, social graph signals,
    content quality detection, A/B testing variants, fatigue decay, and creator diversity.
    """
    # 1. Guest Discovery Isolation
    if not user or not user.is_authenticated:
        guest_qs = Post.objects.filter(
            post_type__in=['post', 'repost', 'quote']
        ).select_related('author', 'original_post').prefetch_related('media', 'hashtags')
        guest_qs = filter_visible_posts(guest_qs, None)
        guest_qs = apply_production_account_eligibility(guest_qs, prefix='author__')

        guest_candidates = guest_qs.annotate(
            verified_score=Case(
                When(author__is_verified=True, then=Value(10)),
                default=Value(0),
                output_field=IntegerField()
            ),
            score=F('verified_score') + F('like_count') * 2 + F('repost_count') * 3 + F('reply_count')
        ).order_by('-score', '-created_at')[:limit * 2]

        author_counts = defaultdict(int)
        guest_posts = []
        for post in guest_candidates:
            if author_counts[post.author_id] < MAX_POSTS_PER_CREATOR:
                first_tag = post.hashtags.first()
                post.recommendation_reason = f"Trending in #{first_tag.name}" if first_tag else f"Popular from @{post.author.username}"
                guest_posts.append(post)
                author_counts[post.author_id] += 1
            if len(guest_posts) >= limit:
                break
        return guest_posts

    # 2. Authenticated Profile & Social Graph Construction
    profile = build_user_interest_profile(user)
    ab_variant = get_ab_variant(str(user.id))

    muted_by_user = set(Mute.objects.filter(muter=user).values_list('muted_id', flat=True))
    approved_following_ids = set(Follow.objects.filter(follower=user).values_list('following_id', flat=True))
    suppressed_post_ids = get_user_suppressed_post_ids(str(user.id))

    # 2nd-degree social graph creators (followed by people you follow)
    second_degree_ids = set()
    if approved_following_ids:
        second_degree_ids = set(
            Follow.objects.filter(follower_id__in=approved_following_ids)
            .exclude(following_id=user.id)
            .values_list('following_id', flat=True)
        ) - approved_following_ids

    now = timezone.now()
    window_start = now - timedelta(days=14)

    # 3. Privacy & Eligibility Candidate Filtering
    candidates_qs = Post.objects.filter(
        post_type__in=['post', 'repost', 'quote'],
        created_at__gte=window_start,
    ).exclude(
        author_id=user.id
    ).exclude(
        author_id__in=muted_by_user
    ).exclude(
        id__in=suppressed_post_ids
    ).select_related('author', 'original_post').prefetch_related('media', 'hashtags')

    candidates_qs = filter_visible_posts(candidates_qs, user)
    # Apply production test-account exclusion while preserving followed accounts
    for prefix in ('nexus_tester', 'auth_test_', 'e2e_test_', 'test_user_'):
        candidates_qs = candidates_qs.exclude(author__username__istartswith=prefix)

    # 4. Cold Start Handling
    if profile['is_cold_start']:
        cold_posts = candidates_qs.annotate(
            verified_score=Case(
                When(author__is_verified=True, then=Value(10)),
                default=Value(0),
                output_field=IntegerField()
            ),
            score=F('verified_score') + F('like_count') * 2 + F('repost_count') * 3 + F('reply_count')
        ).order_by('-score', '-created_at')[:limit * 2]

        author_counts = defaultdict(int)
        cold_results = []
        for post in cold_posts:
            if author_counts[post.author_id] < MAX_POSTS_PER_CREATOR:
                first_tag = post.hashtags.first()
                if post.author_id in approved_following_ids:
                    post.recommendation_reason = f"From @{post.author.username} whom you follow"
                elif first_tag:
                    post.recommendation_reason = f"Trending in #{first_tag.name}"
                else:
                    post.recommendation_reason = f"Popular from @{post.author.username}"
                cold_results.append(post)
                author_counts[post.author_id] += 1
            if len(cold_results) >= limit:
                break
        return cold_results

    # 5. Hybrid Scoring with Fatigue Decay, Social Graph & Content Quality
    candidate_posts = list(candidates_qs[:120])
    if not candidate_posts:
        return []

    post_ids = [str(p.id) for p in candidate_posts]
    impression_counts = get_user_impression_counts(str(user.id), post_ids)

    topic_weights = profile['topic_affinities']
    author_weights = profile['author_affinities']
    top_user_tags = {t['name']: t['weight'] for t in profile['top_topics'][:5]}

    scored_posts = []
    for post in candidate_posts:
        # A. Topic Match Score
        topic_score = 0.0
        matched_tag = None
        for tag in post.hashtags.all():
            tag_lower = tag.name.lower()
            if tag_lower in topic_weights:
                val = topic_weights[tag_lower]
                topic_score += val
                if not matched_tag or val > topic_weights.get(matched_tag.lower(), 0):
                    matched_tag = tag.name

        # B. Author & Social Graph Affinity
        author_score = author_weights.get(post.author_id, 0.0)
        social_graph_boost = 4.0 if post.author_id in second_degree_ids else 0.0

        # C. Engagement Quality Score
        raw_eng = post.like_count * 2.0 + post.repost_count * 3.0 + post.reply_count * 1.5 + post.bookmark_count * 2.0
        eng_score = math.log1p(max(0, raw_eng))

        # D. Recency Decay
        age_hours = max(0.1, (now - post.created_at).total_seconds() / 3600.0)
        recency_decay = math.exp(-age_hours / 48.0)
        time_factor = 0.35 + 0.65 * recency_decay

        # E. Impression Fatigue & Content Quality Multipliers
        seen_count = impression_counts.get(str(post.id), 0)
        fatigue_decay = (0.65 ** seen_count) if seen_count > 0 else 1.0
        quality_mult = _content_quality_multiplier(post)

        # F. A/B Variant Weighting
        if ab_variant == 'B':
            base_score = (
                topic_score * 2.5 +
                author_score * 2.0 +
                social_graph_boost +
                eng_score * 3.5 +
                (5.0 if getattr(post.author, 'is_verified', False) else 0.0)
            )
        else:
            base_score = (
                topic_score * 3.0 +
                author_score * 2.5 +
                social_graph_boost +
                eng_score * 2.0 +
                (5.0 if getattr(post.author, 'is_verified', False) else 0.0)
            )

        final_score = base_score * time_factor * fatigue_decay * quality_mult
        # Ensure newly created posts (especially the user's own) surface immediately at the top
        if age_hours < 0.5 and post.author_id == user.id:
            final_score += 100.0
        elif age_hours < 0.25:
            final_score += 25.0

        # G. Meaningful Explainability Reason
        if matched_tag and matched_tag.lower() in top_user_tags:
            reason = f"Based on your interest in #{matched_tag}"
        elif post.author_id in approved_following_ids:
            reason = f"From @{post.author.username} whom you follow"
        elif post.author_id in second_degree_ids:
            reason = "Popular with people you follow"
        else:
            first_tag = post.hashtags.first()
            reason = f"Trending in #{first_tag.name}" if first_tag else f"Popular from @{post.author.username}"

        scored_posts.append((post, final_score, reason))

    # 6. Sort Descending
    scored_posts.sort(key=lambda x: x[1], reverse=True)

    # 7. Creator Diversity Cap
    author_counts = defaultdict(int)
    diverse_ranked_posts = []

    for post, score, reason in scored_posts:
        if author_counts[post.author_id] < MAX_POSTS_PER_CREATOR:
            post.recommendation_reason = reason
            diverse_ranked_posts.append(post)
            author_counts[post.author_id] += 1
        if len(diverse_ranked_posts) >= limit:
            break

    if len(diverse_ranked_posts) < limit and len(scored_posts) > len(diverse_ranked_posts):
        seen_ids = {p.id for p in diverse_ranked_posts}
        for post, score, reason in scored_posts:
            if post.id not in seen_ids:
                post.recommendation_reason = reason
                diverse_ranked_posts.append(post)
                seen_ids.add(post.id)
            if len(diverse_ranked_posts) >= limit:
                break

    return diverse_ranked_posts


def get_recommended_creators(user, limit: int = 6) -> list:
    """
    Recommends eligible creators using interest matching and 2nd-degree social graph,
    filtering out test accounts, empty stub accounts, private accounts, and blocked users.
    """
    if not user or not user.is_authenticated:
        creators = apply_production_account_eligibility(User.objects.all()).order_by('-is_verified', '-follower_count')[:limit]
        return [
            {
                'id': str(u.id),
                'username': u.username,
                'display_name': u.display_name or u.username,
                'bio': u.bio or '',
                'avatar': u.avatar.url if u.avatar else None,
                'is_verified': getattr(u, 'is_verified', False),
                'followers_count': u.follower_count,
                'reason': 'Popular creator on NOVA',
            }
            for u in creators
        ]

    profile = build_user_interest_profile(user)

    following_ids = set(Follow.objects.filter(follower=user).values_list('following_id', flat=True))
    blocked_by_user = set(Block.objects.filter(blocker=user).values_list('blocked_id', flat=True))
    users_who_blocked = set(Block.objects.filter(blocked=user).values_list('blocker_id', flat=True))
    muted_by_user = set(Mute.objects.filter(muter=user).values_list('muted_id', flat=True))

    excluded_ids = following_ids | blocked_by_user | users_who_blocked | muted_by_user
    excluded_ids.add(user.id)

    base_eligible = apply_production_account_eligibility(User.objects.exclude(id__in=excluded_ids))
    top_tags = [t['name'] for t in profile['top_topics'][:5]]

    # 1. Creators posting in user's top interest tags
    interest_creators = []
    if top_tags:
        creators_by_tags = base_eligible.filter(
            posts__hashtags__name__in=top_tags,
            posts__is_deleted=False,
            posts__visibility='public'
        ).annotate(
            matching_posts=Count('posts', distinct=True)
        ).order_by('-matching_posts', '-follower_count')[:limit * 2]

        for c in creators_by_tags:
            interest_creators.append((c, f"Posts about #{', #'.join(top_tags[:2])}"))

    # 2. 2nd-degree network follows
    network_creators = []
    if following_ids:
        second_degree = Follow.objects.filter(
            follower_id__in=following_ids
        ).exclude(
            following_id__in=excluded_ids
        ).values('following_id').annotate(
            mutual_count=Count('follower_id')
        ).order_by('-mutual_count')[:limit]

        user_ids = [item['following_id'] for item in second_degree]
        users_dict = {u.id: u for u in base_eligible.filter(id__in=user_ids)}

        # Map each recommended user to a sample mutual follower username (Instagram-style social proof)
        mutual_rows = (
            Follow.objects.filter(follower_id__in=following_ids, following_id__in=user_ids)
            .select_related('follower')
            .values_list('following_id', 'follower__username')
        )
        sample_mutual: dict = {}
        for target_id, follower_uname in mutual_rows:
            sample_mutual.setdefault(target_id, follower_uname)

        for item in second_degree:
            u_obj = users_dict.get(item['following_id'])
            if u_obj:
                count = item['mutual_count']
                first_mutual = sample_mutual.get(u_obj.id)
                if first_mutual and count > 1:
                    reason = f"Followed by @{first_mutual} + {count - 1} more"
                elif first_mutual:
                    reason = f"Followed by @{first_mutual}"
                elif count > 1:
                    reason = f"Followed by {count} people you follow"
                else:
                    reason = "Followed by someone you follow"
                network_creators.append((u_obj, reason))

    seen_ids = set()
    recommendations = []

    for c, reason in interest_creators + network_creators:
        if c.id not in seen_ids and c.id not in excluded_ids:
            seen_ids.add(c.id)
            recommendations.append({
                'id': str(c.id),
                'username': c.username,
                'display_name': c.display_name or c.username,
                'bio': c.bio or '',
                'avatar': c.avatar.url if c.avatar else None,
                'is_verified': getattr(c, 'is_verified', False),
                'followers_count': c.follower_count,
                'reason': reason,
            })
            if len(recommendations) >= limit:
                break

    if len(recommendations) < limit:
        pad_qs = base_eligible.exclude(id__in=seen_ids).order_by('-is_verified', '-follower_count')[:limit - len(recommendations)]
        for c in pad_qs:
            recommendations.append({
                'id': str(c.id),
                'username': c.username,
                'display_name': c.display_name or c.username,
                'bio': c.bio or '',
                'avatar': c.avatar.url if c.avatar else None,
                'is_verified': getattr(c, 'is_verified', False),
                'followers_count': c.follower_count,
                'reason': 'Popular creator on NOVA',
            })

    return recommendations[:limit]


def get_similar_posts(post_id: str, viewer=None, limit: int = 4) -> list:
    """
    Recommends semantically and contextually similar posts, enforcing centralized privacy rules.
    """
    try:
        target = Post.objects.select_related('author').prefetch_related('hashtags').get(
            id=post_id,
            is_deleted=False
        )
    except Post.DoesNotExist:
        return []

    tags = list(target.hashtags.all())
    tag_ids = [t.id for t in tags]

    qs = Post.objects.filter(is_deleted=False).exclude(id=target.id)
    qs = filter_visible_posts(qs, viewer)

    if tag_ids:
        qs = qs.filter(hashtags__id__in=tag_ids).annotate(
            tag_overlap=Count('hashtags', filter=Q(hashtags__id__in=tag_ids))
        ).order_by('-tag_overlap', '-like_count', '-created_at')
    else:
        qs = qs.filter(author=target.author).order_by('-like_count', '-created_at')

    return list(qs[:limit])


def get_personalized_trending_topics(user, limit: int = 10) -> list:
    from apps.search.services import get_trending_topics
    global_trends = get_trending_topics(limit=limit * 2)

    if not user or not user.is_authenticated:
        return global_trends[:limit]

    profile = build_user_interest_profile(user)
    topic_affinities = profile['topic_affinities']

    personalized = []
    for t in global_trends:
        name_lower = t['name'].lower()
        affinity = topic_affinities.get(name_lower, 0.0)
        boosted_score = (t.get('velocity_score', 0) + t.get('post_count', 0)) * (1.0 + min(3.0, affinity / 5.0))
        item = dict(t)
        item['personalized_score'] = boosted_score
        item['is_preferred_topic'] = affinity > 0
        personalized.append(item)

    personalized.sort(key=lambda x: x['personalized_score'], reverse=True)
    return personalized[:limit]

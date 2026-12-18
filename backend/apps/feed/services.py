from django.db.models import F, Q
from apps.posts.models import Post, Hashtag
from apps.accounts.models import Follow, User

def get_home_feed_queryset(user):
    """
    Returns posts exclusively from users the current user follows (plus the user's own posts),
    ordered newest first, strictly respecting privacy and block relationships.
    """
    from apps.posts.privacy import filter_visible_posts
    following_ids = list(Follow.objects.filter(follower=user).values_list('following_id', flat=True))
    following_ids.append(user.id)

    qs = Post.objects.filter(
        author_id__in=following_ids,
        is_deleted=False,
        post_type__in=['post', 'repost', 'quote']
    )
    qs = filter_visible_posts(qs, user)
    return qs.select_related('author', 'original_post')\
     .prefetch_related('media', 'hashtags')\
     .order_by('-created_at')


def get_discovery_feed_queryset(user=None):
    """
    Returns public posts ordered by engagement (likes, reposts, replies) and recency,
    strictly enforcing privacy and production account eligibility.
    """
    from apps.posts.privacy import filter_visible_posts, apply_production_account_eligibility
    qs = Post.objects.filter(
        is_deleted=False,
        post_type__in=['post', 'repost', 'quote']
    )
    qs = filter_visible_posts(qs, user)
    qs = apply_production_account_eligibility(qs, prefix='author__')

    return qs.annotate(
        engagement_score=F('like_count') * 2 + F('repost_count') * 3 + F('reply_count')
    ).select_related('author', 'original_post')\
     .prefetch_related('media', 'hashtags')\
     .order_by('-engagement_score', '-created_at')

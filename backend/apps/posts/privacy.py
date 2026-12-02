"""
Centralized Privacy, Authorization, and Eligibility Helpers
===========================================================
Enforces consistent visibility rules across all content entry points:
Posts REST API, Search, Discover, Personalized Feed, Similar Posts, and Hashtags.
"""

from django.db.models import Q
from apps.accounts.models import Follow, Block


TEST_USERNAME_PREFIXES = ('nexus_tester', 'auth_test_', 'e2e_test_', 'test_user_')


def get_viewer_relationships(viewer):
    """
    Returns (following_ids, blocked_ids) for an authenticated viewer,
    or (set(), set()) for unauthenticated guests.
    """
    if not viewer or not viewer.is_authenticated:
        return set(), set()
    following_ids = set(Follow.objects.filter(follower=viewer).values_list('following_id', flat=True))
    blocked_by_user = set(Block.objects.filter(blocker=viewer).values_list('blocked_id', flat=True))
    users_who_blocked = set(Block.objects.filter(blocked=viewer).values_list('blocker_id', flat=True))
    return following_ids, (blocked_by_user | users_who_blocked)


def filter_visible_posts(qs, viewer=None):
    """
    Enforces strict post visibility and private-account authorization:
    - Guests: only visibility='public', author.is_private=False, author.is_active=True.
    - Authenticated viewers:
      * Own posts (author=viewer) are always visible.
      * Public posts by active non-private authors (unless blocked).
      * Followers-only or private-account posts ONLY if viewer is an approved follower.
      * Strictly private ('private') posts ONLY visible to the author.
    """
    qs = qs.filter(is_deleted=False, author__is_active=True)

    if not viewer or not viewer.is_authenticated:
        return qs.filter(visibility='public', author__is_private=False)

    following_ids, blocked_ids = get_viewer_relationships(viewer)
    if blocked_ids:
        qs = qs.exclude(author_id__in=blocked_ids)

    return qs.filter(
        Q(author=viewer) |
        Q(visibility='public', author__is_private=False) |
        Q(visibility__in=['public', 'followers'], author_id__in=following_ids)
    )


def apply_production_account_eligibility(qs, prefix=''):
    """
    Filters out inactive accounts, private accounts, and automated test accounts
    from public discovery & creator recommendations while keeping eligible new creators.
    """
    qs = qs.filter(**{f'{prefix}is_active': True, f'{prefix}is_private': False})
    for p in TEST_USERNAME_PREFIXES:
        qs = qs.exclude(**{f'{prefix}username__istartswith': p})

    return qs

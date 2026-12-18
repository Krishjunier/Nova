from rest_framework import generics, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from apps.posts.serializers import PostSerializer, HashtagSerializer, build_post_serializer_context
from apps.posts.models import Post, Hashtag
from apps.accounts.models import User, Follow
from apps.accounts.serializers import UserSummarySerializer
from .services import get_home_feed_queryset, get_discovery_feed_queryset
from .bot import publish_bot_news, get_or_create_bot_user
from .recommendations import (
    get_personalized_feed_queryset,
    get_recommended_creators,
    get_similar_posts,
    build_user_interest_profile,
    get_personalized_trending_topics,
)
from .intelligence import (
    record_post_impressions,
    record_negative_feedback,
    get_feed_quality_metrics,
    get_creator_analytics,
)

class HomeFeedView(generics.ListAPIView):
    """
    Following feed: strictly reverse-chronological posts from accounts the
    authenticated user follows (plus their own posts), with no unrelated recommendations.
    """
    serializer_class = PostSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        if self.request.user.is_authenticated:
            return get_home_feed_queryset(self.request.user)
        return Post.objects.none()

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        if page is not None:
            ctx = build_post_serializer_context(page, request)
            serializer = self.get_serializer(page, many=True, context=ctx)
            return self.get_paginated_response(serializer.data)
        items = list(queryset)
        ctx = build_post_serializer_context(items, request)
        serializer = self.get_serializer(items, many=True, context=ctx)
        return Response(serializer.data)


class DiscoveryFeedView(generics.ListAPIView):
    serializer_class = PostSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        return get_discovery_feed_queryset(self.request.user if self.request.user.is_authenticated else None)


class TrendingHashtagsView(generics.ListAPIView):
    serializer_class = HashtagSerializer
    permission_classes = [permissions.AllowAny]
    pagination_class = None

    def list(self, request, *args, **kwargs):
        from django.core.cache import cache
        cached = cache.get('feed:trending_hashtags')
        if cached is not None:
            return Response(cached)
        data = self.get_serializer(self.get_queryset(), many=True).data
        cache.set('feed:trending_hashtags', data, timeout=120)
        return Response(data)

    def get_queryset(self):
        return Hashtag.objects.filter(post_count__gt=0).order_by('-post_count')[:10]


class SuggestedUsersView(generics.ListAPIView):
    serializer_class = UserSummarySerializer
    permission_classes = [permissions.AllowAny]
    pagination_class = None

    def list(self, request, *args, **kwargs):
        from django.core.cache import cache
        uid = str(request.user.id) if request.user.is_authenticated else 'guest'
        cache_key = f'feed:suggested:{uid}'
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)
        data = self.get_serializer(self.get_queryset(), many=True).data
        cache.set(cache_key, data, timeout=120)
        return Response(data)

    def get_queryset(self):
        qs = User.objects.filter(is_active=True)
        if self.request.user.is_authenticated:
            following_ids = Follow.objects.filter(follower=self.request.user).values_list('following_id', flat=True)
            qs = qs.exclude(id__in=following_ids).exclude(id=self.request.user.id)
        return qs.order_by('-follower_count', '-date_joined')[:6]


class BotGenerateNewsView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        count = int(request.data.get('count', 2))
        count = max(1, min(count, 5))
        posts = publish_bot_news(count=count)
        serialized = PostSerializer(posts, many=True, context={'request': request}).data
        return Response({
            'status': 'success',
            'count': len(posts),
            'posts': serialized
        }, status=status.HTTP_201_CREATED)


class BotStatusView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        from django.core.cache import cache
        cached = cache.get('feed:bot_status')
        if cached is not None:
            return Response(cached)
        bot = get_or_create_bot_user()
        total_bot_posts = bot.posts.filter(is_deleted=False).count()
        payload = {
            'bot_username': bot.username,
            'bot_display_name': bot.display_name,
            'is_verified': bot.is_verified,
            'total_posts': total_bot_posts,
            'provider': 'Google Gemini API (gemini-3.5-flash)'
        }
        cache.set('feed:bot_status', payload, timeout=120)
        return Response(payload)


class PersonalizedForYouFeedView(APIView):
    """
    AI-Powered Personalized 'For You' Feed.
    Ranks posts based on user interests, interactions, creator affinities, and recency.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        from django.core.cache import cache
        limit = int(request.query_params.get('limit', 20))
        page = int(request.query_params.get('page', 1))
        offset = max(0, (page - 1) * limit)

        user = request.user if request.user.is_authenticated else None
        uid = str(user.id) if user else 'guest'
        cache_key = f"rec:for_you:{uid}:p{page}:l{limit}"
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)

        posts = get_personalized_feed_queryset(user, limit=max(limit * 3, 60))
        page_posts = posts[offset:offset + limit]

        ctx = build_post_serializer_context(page_posts, request)
        serialized = PostSerializer(page_posts, many=True, context=ctx).data
        next_page = page + 1 if len(posts) > offset + limit else None

        payload = {
            'count': len(posts),
            'page': page,
            'next': next_page,
            'results': serialized,
        }
        cache.set(cache_key, payload, timeout=20)
        return Response(payload)


class RecommendedCreatorsView(APIView):
    """
    Instagram-style 'Suggested for you' Creator Recommendations.
    Suggests creators tailored to the user's detected interests and 2nd-degree mutuals.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        from django.core.cache import cache
        limit = min(int(request.query_params.get('limit', 6)), 20)
        user = request.user if request.user.is_authenticated else None
        uid = str(user.id) if user else 'guest'
        cache_key = f'rec:creators:{uid}:l{limit}'
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)
        creators = get_recommended_creators(user, limit=limit)
        cache.set(cache_key, creators, timeout=120)
        return Response(creators)


class SimilarPostsView(APIView):
    """
    Content-Similarity Discovery.
    Given a post ID, returns semantically related posts sharing hashtags and topic clusters.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, pk):
        limit = int(request.query_params.get('limit', 4))
        viewer = request.user if request.user.is_authenticated else None
        posts = get_similar_posts(str(pk), viewer=viewer, limit=limit)
        ctx = build_post_serializer_context(posts, request)
        serialized = PostSerializer(posts, many=True, context=ctx).data
        return Response({
            'target_post_id': str(pk),
            'count': len(posts),
            'similar_posts': serialized,
        })


class UserInterestsView(APIView):
    """
    Returns the user's detected interest profile, weighted topics, and top authors.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        profile = build_user_interest_profile(request.user)
        return Response({
            'user_id': str(request.user.id),
            'username': request.user.username,
            'total_signals': profile['total_signals'],
            'is_cold_start': profile['is_cold_start'],
            'top_topics': profile['top_topics'],
            'top_authors': profile['top_authors'],
        })


class PersonalizedTrendingView(APIView):
    """
    Blends global trending velocity with the user's personal interests.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        limit = int(request.query_params.get('limit', 10))
        user = request.user if request.user.is_authenticated else None
        topics = get_personalized_trending_topics(user, limit=limit)
        return Response(topics)


class ImpressionRecordView(APIView):
    """
    Records batch impressions for posts displayed in the user's viewport.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        post_ids = request.data.get('post_ids', [])
        feed_type = request.data.get('feed_type', 'for-you')
        if not isinstance(post_ids, list):
            return Response({'error': 'post_ids must be a list'}, status=status.HTTP_400_BAD_REQUEST)

        recorded = record_post_impressions(str(request.user.id), post_ids, feed_type=feed_type)
        return Response({'success': True, 'recorded_count': recorded})


class FeedQualityMetricsView(APIView):
    """
    Returns recommendation quality, engagement rate (CTR), and hide rate metrics.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        user_id = str(request.user.id) if request.user.is_authenticated else None
        metrics = get_feed_quality_metrics(user_id)
        return Response(metrics)


class PostNotInterestedView(APIView):
    """
    Negative Feedback: flags a post as 'Not Interested', immediately penalizing
    its hashtags and author in the user's recommendation profile.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            post = Post.objects.select_related('author').prefetch_related('hashtags').get(id=pk)
        except Post.DoesNotExist:
            return Response({'error': 'Post not found'}, status=status.HTTP_404_NOT_FOUND)

        tags = [t.name for t in post.hashtags.all()]
        record_negative_feedback(
            user_id=str(request.user.id),
            post_id=str(pk),
            action='not_interested',
            hashtags=tags,
            author_id=str(post.author_id)
        )
        return Response({
            'success': True,
            'message': 'Post marked as Not Interested. We will show fewer posts like this.',
            'post_id': str(pk)
        })


class PostHideView(APIView):
    """
    Suppresses a post from appearing in any feed for the active user.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        try:
            post = Post.objects.get(id=pk)
            author_id = str(post.author_id)
        except Post.DoesNotExist:
            author_id = None

        record_negative_feedback(
            user_id=str(request.user.id),
            post_id=str(pk),
            action='hide_post',
            author_id=author_id
        )
        return Response({
            'success': True,
            'message': 'Post hidden from feed.',
            'post_id': str(pk)
        })


class CreatorAnalyticsView(APIView):
    """
    NOVA 2.5 Creator Analytics Dashboard:
    Returns total impressions, engagement rate, follower growth (7d/30d), and top performing posts.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        data = get_creator_analytics(request.user)
        return Response(data)

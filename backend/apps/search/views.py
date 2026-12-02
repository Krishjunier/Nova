from rest_framework import views, permissions, status
from rest_framework.response import Response
from apps.accounts.serializers import UserSummarySerializer
from apps.posts.serializers import PostSerializer, HashtagSerializer
from .services import (
    search_users_ranked,
    search_posts_ranked,
    search_hashtags_ranked,
    get_trending_topics,
    get_smart_user_suggestions,
    save_user_search,
    get_user_search_history,
    delete_user_search_item,
    clear_user_search_history,
)

class SearchView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        import re
        raw_query = request.query_params.get('q', '')
        query = re.sub(r'[\x00-\x1f\x7f-\x9f]', '', raw_query).strip()
        if len(query) > 120:
            query = query[:120]

        search_type = request.query_params.get('type', 'top').lower()
        has_media = request.query_params.get('has_media', '').lower() in ('true', '1')
        media_type = request.query_params.get('media_type')
        from_user = request.query_params.get('from_user')
        verified_only = request.query_params.get('verified_only', '').lower() in ('true', '1')

        if not query:
            return Response({
                'query': '',
                'search_type': search_type,
                'users': [],
                'posts': [],
                'hashtags': [],
            })

        # Save to search history asynchronously so search latency is not blocked by MongoDB write
        if request.user.is_authenticated:
            import threading
            uid = str(request.user.id)
            threading.Thread(target=save_user_search, args=(uid, query, search_type), daemon=True).start()

        from django.core.cache import cache
        uid = str(request.user.id) if request.user.is_authenticated else 'guest'
        cache_key = f"search:{uid}:{search_type}:{query.lower()}:{has_media}:{media_type}:{from_user}:{verified_only}"
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)

        results = {
            'query': query,
            'search_type': search_type,
            'users': [],
            'posts': [],
            'hashtags': [],
        }

        # 1. Users Search
        if search_type in ['top', 'people']:
            users = search_users_ranked(
                query=query,
                current_user=request.user if request.user.is_authenticated else None,
                verified_only=verified_only,
                limit=15 if search_type == 'people' else 6
            )
            results['users'] = UserSummarySerializer(users, many=True, context={'request': request}).data

        # 2. Hashtags Search
        if search_type in ['top', 'hashtags']:
            tags = search_hashtags_ranked(query=query, limit=12 if search_type == 'hashtags' else 5)
            results['hashtags'] = HashtagSerializer(tags, many=True).data

        # 3. Posts Search
        if search_type in ['top', 'latest', 'posts', 'media']:
            from apps.posts.serializers import build_post_serializer_context
            posts = list(search_posts_ranked(
                query=query,
                search_type=search_type,
                has_media=has_media,
                media_type=media_type,
                from_user=from_user,
                current_user=request.user if request.user.is_authenticated else None,
                limit=25
            ))
            ctx = build_post_serializer_context(posts, request)
            results['posts'] = PostSerializer(posts, many=True, context=ctx).data

        cache.set(cache_key, results, timeout=15)
        return Response(results)


class SearchHistoryView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        history = get_user_search_history(str(request.user.id), limit=15)
        return Response(history)

    def post(self, request):
        query = request.data.get('query', '').strip()
        search_type = request.data.get('search_type', 'top')
        if not query:
            return Response({'error': 'Query is required.'}, status=status.HTTP_400_BAD_REQUEST)
        save_user_search(str(request.user.id), query, search_type)
        return Response({'success': True, 'query': query}, status=status.HTTP_201_CREATED)

    def delete(self, request):
        clear_user_search_history(str(request.user.id))
        return Response({'success': True, 'message': 'Search history cleared.'})


class SearchHistoryDetailView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, pk):
        delete_user_search_item(str(request.user.id), pk)
        return Response({'success': True, 'removed': pk})


class TrendingTopicsView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        limit = int(request.query_params.get('limit', 10))
        topics = get_trending_topics(limit=limit)
        return Response(topics)


class SearchSuggestionsView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        limit = int(request.query_params.get('limit', 6))
        users = get_smart_user_suggestions(
            current_user=request.user if request.user.is_authenticated else None,
            limit=limit
        )
        return Response(UserSummarySerializer(users, many=True, context={'request': request}).data)


class ExploreFeedView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        from apps.feed.services import get_discovery_feed_queryset
        trending = get_trending_topics(limit=6)
        posts_qs = get_discovery_feed_queryset(request.user if request.user.is_authenticated else None)[:25]
        return Response({
            'trending_topics': trending,
            'posts': PostSerializer(posts_qs, many=True, context={'request': request}).data
        })

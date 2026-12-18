from django.shortcuts import get_object_or_404
from django.db.models import F
from rest_framework import generics, status, permissions, views, exceptions
from rest_framework.response import Response
from .models import Post, Hashtag
from .serializers import PostSerializer, CreatePostSerializer, HashtagSerializer
from .privacy import filter_visible_posts

class PostListCreateView(generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return CreatePostSerializer
        return PostSerializer

    def get_queryset(self):
        author = (self.request.query_params.get('author') or '').strip()
        tab = (self.request.query_params.get('tab') or 'posts').strip().lower()

        base_qs = (
            Post.objects.filter(is_deleted=False)
            .select_related('author', 'original_post')
            .prefetch_related('media', 'hashtags')
        )

        if author:
            if tab == 'replies':
                qs = base_qs.filter(author__username__iexact=author, post_type='reply')
            elif tab == 'media':
                qs = base_qs.filter(author__username__iexact=author, media__isnull=False).distinct()
            elif tab == 'highlights':
                qs = base_qs.filter(
                    author__username__iexact=author,
                    post_type__in=['post', 'quote'],
                ).order_by('-like_count', '-repost_count', '-created_at')
            elif tab == 'likes':
                from apps.accounts.models import User, Follow
                target_user = User.objects.filter(username__iexact=author).first()
                if not target_user:
                    return Post.objects.none()
                if target_user.is_private:
                    is_allowed = self.request.user.is_authenticated and (
                        self.request.user.id == target_user.id
                        or Follow.objects.filter(follower=self.request.user, following=target_user).exists()
                    )
                    if not is_allowed:
                        return Post.objects.none()
                qs = base_qs.filter(likes__user=target_user).order_by('-likes__created_at')
            else:
                qs = base_qs.filter(
                    author__username__iexact=author,
                    post_type__in=['post', 'repost', 'quote'],
                )
        else:
            qs = base_qs.filter(post_type__in=['post', 'repost', 'quote'])

        return filter_visible_posts(qs, self.request.user)

    def create(self, request, *args, **kwargs):
        from apps.moderation.ratelimit import check_rate_limit
        from apps.moderation.safety import check_post_safety, log_moderation_audit
        from apps.moderation.models import Report

        allowed, _, retry_after = check_rate_limit('create_post', str(request.user.id), limit=15, window_seconds=300)
        if not allowed:
            return Response(
                {'error': f'Rate limit exceeded. Please wait {retry_after}s.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS
            )

        content = request.data.get('content', '')
        safety = check_post_safety(request.user, content)
        if safety['action'] in ('rate_limit_block', 'block_duplicate'):
            code = status.HTTP_429_TOO_MANY_REQUESTS if safety['action'] == 'rate_limit_block' else status.HTTP_400_BAD_REQUEST
            return Response({'error': safety['message'], 'flags': safety['flags']}, status=code)

        serializer = self.get_serializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        post = serializer.save()

        from django.core.cache import cache
        cache.delete(f"rec:for_you:{request.user.id}:p1:l20")
        cache.delete("rec:for_you:guest:p1:l20")
        cache.delete("feed:trending_hashtags")

        if safety['action'] == 'flag_for_review':
            Report.objects.create(
                reporter=request.user,
                reported_user=request.user,
                post=post,
                reason='spam',
                details=f"Automated safety flag (risk_score={safety['risk_score']}): {', '.join(safety['flags'])}",
                status='pending'
            )
            log_moderation_audit(str(request.user.id), 'auto_flag_post', 'post', str(post.id), safety)

        return Response(PostSerializer(post, context={'request': request}).data, status=status.HTTP_201_CREATED)


class PostDetailView(generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]
    serializer_class = PostSerializer

    def get_queryset(self):
        qs = Post.objects.filter(is_deleted=False)\
            .select_related('author', 'original_post')\
            .prefetch_related('media', 'hashtags')
        return filter_visible_posts(qs, self.request.user)

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        # Increment view count atomically
        Post.objects.filter(pk=instance.pk).update(view_count=F('view_count') + 1)
        instance.refresh_from_db(fields=['view_count'])
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    def perform_destroy(self, instance):
        if instance.author != self.request.user and not self.request.user.is_staff:
            raise exceptions.PermissionDenied("You cannot delete another user's post.")
        instance.is_deleted = True
        instance.save(update_fields=['is_deleted'])


class PostRepliesListView(generics.ListCreateAPIView):
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    def get_serializer_class(self):
        if self.request.method == 'POST':
            return CreatePostSerializer
        return PostSerializer

    def get_queryset(self):
        parent_id = self.kwargs.get('post_id')
        qs = Post.objects.filter(parent_post_id=parent_id, is_deleted=False)\
            .select_related('author')\
            .prefetch_related('media', 'hashtags')
        return filter_visible_posts(qs, self.request.user)

    def create(self, request, *args, **kwargs):
        parent = get_object_or_404(Post, id=self.kwargs.get('post_id'), is_deleted=False)
        data = request.data.copy()
        data['parent_post'] = str(parent.id)
        data['post_type'] = 'reply'
        serializer = CreatePostSerializer(data=data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        reply = serializer.save()
        return Response(PostSerializer(reply, context={'request': request}).data, status=status.HTTP_201_CREATED)


class RepostToggleView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, post_id):
        original = get_object_or_404(Post, id=post_id, is_deleted=False)
        existing = Post.objects.filter(
            author=request.user,
            original_post=original,
            post_type='repost',
            is_deleted=False
        ).first()

        if existing:
            existing.is_deleted = True
            existing.save(update_fields=['is_deleted'])
            original.repost_count = max(0, original.repost_count - 1)
            original.save(update_fields=['repost_count'])
            return Response({'reposted': False, 'repost_count': original.repost_count})

        Post.objects.create(
            author=request.user,
            original_post=original,
            post_type='repost'
        )
        original.repost_count = F('repost_count') + 1
        original.save(update_fields=['repost_count'])
        original.refresh_from_db(fields=['repost_count'])
        return Response({'reposted': True, 'repost_count': original.repost_count}, status=status.HTTP_201_CREATED)


class HashtagDetailView(generics.ListAPIView):
    serializer_class = PostSerializer
    permission_classes = [permissions.AllowAny]

    def get_queryset(self):
        tag_name = self.kwargs.get('tag').lower().lstrip('#')
        hashtag = get_object_or_404(Hashtag, name=tag_name)
        qs = hashtag.posts.filter(is_deleted=False)\
            .select_related('author')\
            .prefetch_related('media', 'hashtags')
        return filter_visible_posts(qs, self.request.user)

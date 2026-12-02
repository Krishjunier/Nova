from django.shortcuts import get_object_or_404
from rest_framework import views, generics, status, permissions
from rest_framework.response import Response
from .models import Like, Bookmark
from .serializers import BookmarkSerializer
from apps.posts.models import Post

class LikeToggleView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, post_id):
        post = get_object_or_404(Post, id=post_id, is_deleted=False)
        like, created = Like.objects.get_or_create(user=request.user, post=post)

        if not created:
            like.delete()
            return Response({'liked': False, 'like_count': post.likes.count()}, status=status.HTTP_200_OK)

        try:
            from apps.feed.intelligence import mark_impression_interacted
            mark_impression_interacted(str(request.user.id), str(post_id), 'like')
        except Exception:
            pass

        return Response({'liked': True, 'like_count': post.likes.count()}, status=status.HTTP_201_CREATED)


class BookmarkToggleView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, post_id):
        post = get_object_or_404(Post, id=post_id, is_deleted=False)
        bookmark, created = Bookmark.objects.get_or_create(user=request.user, post=post)

        if not created:
            bookmark.delete()
            return Response({'bookmarked': False, 'bookmark_count': post.bookmarks.count()}, status=status.HTTP_200_OK)

        try:
            from apps.feed.intelligence import mark_impression_interacted
            mark_impression_interacted(str(request.user.id), str(post_id), 'bookmark')
        except Exception:
            pass

        return Response({'bookmarked': True, 'bookmark_count': post.bookmarks.count()}, status=status.HTTP_201_CREATED)


class BookmarkListView(generics.ListAPIView):
    permission_classes = [permissions.AllowAny]
    serializer_class = BookmarkSerializer

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return Bookmark.objects.none()
        return Bookmark.objects.filter(user=self.request.user, post__is_deleted=False)\
            .select_related('post__author')\
            .prefetch_related('post__media', 'post__hashtags')

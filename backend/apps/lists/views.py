from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status, views, exceptions
from rest_framework.response import Response
from .models import UserList, ListMember
from .serializers import UserListSerializer
from apps.posts.models import Post
from apps.posts.serializers import PostSerializer
from apps.accounts.models import User

class ListListCreateView(generics.ListCreateAPIView):
    serializer_class = UserListSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    def get_queryset(self):
        if not self.request.user.is_authenticated:
            return UserList.objects.none()
        return UserList.objects.filter(owner=self.request.user)

    def perform_create(self, serializer):
        serializer.save(owner=self.request.user)


class ListDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = UserListSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return UserList.objects.filter(owner=self.request.user)


class ListMemberToggleView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk, username):
        user_list = get_object_or_404(UserList, id=pk, owner=request.user)
        target_user = get_object_or_404(User, username__iexact=username)

        member = ListMember.objects.filter(user_list=user_list, user=target_user).first()
        if member:
            member.delete()
            return Response({'added': False})

        ListMember.objects.create(user_list=user_list, user=target_user)
        return Response({'added': True}, status=status.HTTP_201_CREATED)


class ListFeedView(generics.ListAPIView):
    serializer_class = PostSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user_list = get_object_or_404(UserList, id=self.kwargs.get('pk'))
        if user_list.is_private and user_list.owner != self.request.user:
            raise exceptions.PermissionDenied("This list is private.")

        member_ids = user_list.members.values_list('user_id', flat=True)
        return Post.objects.filter(
            author_id__in=member_ids,
            is_deleted=False,
            post_type__in=['post', 'repost', 'quote']
        ).select_related('author').prefetch_related('media', 'hashtags').order_by('-created_at')

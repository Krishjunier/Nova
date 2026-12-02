from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status, views
from rest_framework.response import Response
from .models import Community, CommunityMember
from .serializers import CommunitySerializer, CommunityMemberSerializer

class CommunityListCreateView(generics.ListCreateAPIView):
    queryset = Community.objects.all().select_related('creator')
    serializer_class = CommunitySerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    def perform_create(self, serializer):
        community = serializer.save(creator=self.request.user)
        CommunityMember.objects.create(community=community, user=self.request.user, role='admin')


class CommunityDetailView(generics.RetrieveUpdateAPIView):
    queryset = Community.objects.all().select_related('creator')
    serializer_class = CommunitySerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]
    lookup_field = 'slug'


class CommunityJoinToggleView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, slug):
        community = get_object_or_404(Community, slug=slug)
        member = CommunityMember.objects.filter(community=community, user=request.user).first()

        if member:
            if member.role == 'admin' and community.members.filter(role='admin').count() == 1:
                return Response({'error': 'Cannot leave as the only admin.'}, status=status.HTTP_400_BAD_REQUEST)
            member.delete()
            community.member_count = community.members.count()
            community.save(update_fields=['member_count'])
            return Response({'joined': False, 'member_count': community.member_count})

        CommunityMember.objects.create(community=community, user=request.user, role='member')
        community.member_count = community.members.count()
        community.save(update_fields=['member_count'])
        return Response({'joined': True, 'member_count': community.member_count}, status=status.HTTP_201_CREATED)

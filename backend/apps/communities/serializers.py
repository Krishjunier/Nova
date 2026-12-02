from rest_framework import serializers
from .models import Community, CommunityMember
from apps.accounts.serializers import UserSummarySerializer

class CommunitySerializer(serializers.ModelSerializer):
    creator = UserSummarySerializer(read_only=True)
    is_member = serializers.SerializerMethodField()

    class Meta:
        model = Community
        fields = [
            'id', 'name', 'slug', 'description', 'avatar', 'banner',
            'creator', 'is_private', 'member_count', 'is_member', 'created_at'
        ]
        read_only_fields = ['id', 'slug', 'creator', 'member_count', 'created_at']

    def get_is_member(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return obj.members.filter(user=request.user).exists()


class CommunityMemberSerializer(serializers.ModelSerializer):
    user = UserSummarySerializer(read_only=True)

    class Meta:
        model = CommunityMember
        fields = ['id', 'user', 'role', 'joined_at']

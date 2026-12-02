from rest_framework import serializers
from .models import UserList, ListMember
from apps.accounts.serializers import UserSummarySerializer

class ListMemberSerializer(serializers.ModelSerializer):
    user = UserSummarySerializer(read_only=True)

    class Meta:
        model = ListMember
        fields = ['id', 'user', 'created_at']


class UserListSerializer(serializers.ModelSerializer):
    owner = UserSummarySerializer(read_only=True)
    member_count = serializers.SerializerMethodField()

    class Meta:
        model = UserList
        fields = ['id', 'owner', 'name', 'description', 'is_private', 'member_count', 'created_at']
        read_only_fields = ['id', 'owner', 'created_at']

    def get_member_count(self, obj):
        return obj.members.count()

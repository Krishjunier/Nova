from rest_framework import serializers
from .models import Notification
from apps.accounts.serializers import UserSummarySerializer

class NotificationSerializer(serializers.ModelSerializer):
    sender = UserSummarySerializer(read_only=True)
    post_id = serializers.UUIDField(source='post.id', read_only=True)
    post_content = serializers.CharField(source='post.content', read_only=True)

    class Meta:
        model = Notification
        fields = [
            'id', 'sender', 'notification_type', 'post_id', 'post_content',
            'is_read', 'created_at'
        ]

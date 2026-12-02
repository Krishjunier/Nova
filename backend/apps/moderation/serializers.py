from rest_framework import serializers
from .models import Report, Appeal


class ReportSerializer(serializers.ModelSerializer):
    reporter_username = serializers.CharField(source='reporter.username', read_only=True)
    reported_username = serializers.CharField(source='reported_user.username', read_only=True)
    post_content = serializers.CharField(source='post.content', read_only=True, default='')

    class Meta:
        model = Report
        fields = [
            'id', 'reporter', 'reporter_username', 'reported_user', 'reported_username',
            'post', 'post_content', 'message_id', 'reason', 'details', 'status',
            'resolution_notes', 'created_at'
        ]
        read_only_fields = ['id', 'reporter', 'status', 'resolution_notes', 'created_at']

    def create(self, validated_data):
        validated_data['reporter'] = self.context['request'].user
        return super().create(validated_data)


class AppealSerializer(serializers.ModelSerializer):
    appellant_username = serializers.CharField(source='appellant.username', read_only=True)

    class Meta:
        model = Appeal
        fields = [
            'id', 'appellant', 'appellant_username', 'report', 'post',
            'explanation', 'original_action', 'original_reason', 'status',
            'admin_notes', 'restoration_result', 'reviewed_by', 'resolved_at',
            'created_at', 'updated_at'
        ]
        read_only_fields = [
            'id', 'appellant', 'original_action', 'original_reason', 'status',
            'admin_notes', 'restoration_result', 'reviewed_by', 'resolved_at',
            'created_at', 'updated_at'
        ]

    def create(self, validated_data):
        validated_data['appellant'] = self.context['request'].user
        report = validated_data.get('report')
        if report:
            validated_data['original_reason'] = report.reason
            validated_data['original_action'] = report.resolution_notes[:50] if report.resolution_notes else report.status
        return super().create(validated_data)

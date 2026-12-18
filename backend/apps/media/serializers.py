import os
from rest_framework import serializers
from .models import Media

class MediaSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()
    file_name = serializers.SerializerMethodField()

    class Meta:
        model = Media
        fields = ['id', 'url', 'file_name', 'media_type', 'file_size', 'width', 'height', 'created_at']
        read_only_fields = ['id', 'url', 'file_name', 'media_type', 'file_size', 'width', 'height', 'created_at']

    def get_file_name(self, obj):
        if obj.file and obj.file.name:
            return os.path.basename(obj.file.name)
        return 'attachment'

    def get_url(self, obj):
        if getattr(obj, 'external_url', None):
            return obj.external_url
        if obj.file:
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(obj.file.url)
            return obj.file.url
        return None

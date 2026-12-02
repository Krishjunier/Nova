from rest_framework import serializers
from .models import Post, Hashtag
from apps.accounts.serializers import UserSummarySerializer
from apps.media.serializers import MediaSerializer
from apps.media.models import Media

class HashtagSerializer(serializers.ModelSerializer):
    class Meta:
        model = Hashtag
        fields = ['id', 'name', 'post_count', 'created_at']


class PostSerializer(serializers.ModelSerializer):
    author = UserSummarySerializer(read_only=True)
    media = MediaSerializer(many=True, read_only=True)
    hashtags = HashtagSerializer(many=True, read_only=True)
    is_liked = serializers.SerializerMethodField()
    is_bookmarked = serializers.SerializerMethodField()
    is_reposted = serializers.SerializerMethodField()
    original_post = serializers.SerializerMethodField()
    recommendation_reason = serializers.SerializerMethodField()

    class Meta:
        model = Post
        fields = [
            'id', 'author', 'content', 'post_type', 'parent_post',
            'original_post', 'visibility', 'media', 'hashtags',
            'like_count', 'reply_count', 'repost_count', 'bookmark_count',
            'view_count', 'is_liked', 'is_bookmarked', 'is_reposted',
            'recommendation_reason', 'created_at', 'updated_at'
        ]

    def get_recommendation_reason(self, obj):
        return getattr(obj, 'recommendation_reason', None)

    def get_is_liked(self, obj):
        if 'liked_post_ids' in self.context:
            return obj.id in self.context['liked_post_ids']
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return obj.likes.filter(user=request.user).exists()

    def get_is_bookmarked(self, obj):
        if 'bookmarked_post_ids' in self.context:
            return obj.id in self.context['bookmarked_post_ids']
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return obj.bookmarks.filter(user=request.user).exists()

    def get_is_reposted(self, obj):
        if 'reposted_post_ids' in self.context:
            return obj.id in self.context['reposted_post_ids']
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return Post.objects.filter(author=request.user, original_post=obj, post_type='repost', is_deleted=False).exists()

    def get_original_post(self, obj):
        if obj.original_post and not obj.original_post.is_deleted:
            return PostSerializer(obj.original_post, context=self.context).data
        return None


def build_post_serializer_context(posts, request):
    """
    Pre-fetches per-user interaction & follow sets in 4 O(1) batch queries
    to completely eliminate N+1 queries during PostSerializer(many=True).
    """
    ctx = {'request': request}
    user = getattr(request, 'user', None)
    if not user or not user.is_authenticated or not posts:
        return ctx

    from apps.interactions.models import Like, Bookmark
    from apps.accounts.models import Follow

    post_ids = [p.id for p in posts]
    author_ids = {p.author_id for p in posts}

    ctx['liked_post_ids'] = set(
        Like.objects.filter(user=user, post_id__in=post_ids).values_list('post_id', flat=True)
    )
    ctx['bookmarked_post_ids'] = set(
        Bookmark.objects.filter(user=user, post_id__in=post_ids).values_list('post_id', flat=True)
    )
    ctx['reposted_post_ids'] = set(
        Post.objects.filter(
            author=user, original_post_id__in=post_ids, post_type='repost', is_deleted=False
        ).values_list('original_post_id', flat=True)
    )
    ctx['following_author_ids'] = set(
        Follow.objects.filter(follower=user, following_id__in=author_ids).values_list('following_id', flat=True)
    )
    return ctx

    def get_original_post(self, obj):
        if obj.original_post and not obj.original_post.is_deleted:
            return PostSerializer(obj.original_post, context=self.context).data
        return None


class CreatePostSerializer(serializers.ModelSerializer):
    media_ids = serializers.ListField(
        child=serializers.UUIDField(), required=False, write_only=True
    )

    class Meta:
        model = Post
        fields = ['id', 'content', 'post_type', 'parent_post', 'original_post', 'visibility', 'media_ids']

    def validate(self, attrs):
        content = attrs.get('content', '')
        media_ids = attrs.get('media_ids', [])
        post_type = attrs.get('post_type', 'post')

        if not content.strip() and not media_ids and post_type != 'repost':
            raise serializers.ValidationError("Post must contain text content or media.")
        return attrs

    def create(self, validated_data):
        media_ids = validated_data.pop('media_ids', [])
        user = self.context['request'].user
        post = Post.objects.create(author=user, **validated_data)
        if media_ids:
            media_items = Media.objects.filter(id__in=media_ids, uploader=user)
            post.media.set(media_items)
        return post

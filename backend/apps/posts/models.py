import uuid
from django.db import models
from django.conf import settings

class Hashtag(models.Model):
    name = models.CharField(max_length=100, unique=True, db_index=True)
    post_count = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-post_count', '-created_at']

    def __str__(self):
        return f"#{self.name}"


class Post(models.Model):
    POST_TYPES = (
        ('post', 'Post'),
        ('reply', 'Reply'),
        ('repost', 'Repost'),
        ('quote', 'Quote'),
    )

    VISIBILITY_CHOICES = (
        ('public', 'Public'),
        ('followers', 'Followers Only'),
        ('private', 'Private'),
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='posts')
    content = models.TextField(max_length=2000, blank=True)
    post_type = models.CharField(max_length=10, choices=POST_TYPES, default='post')
    
    parent_post = models.ForeignKey(
        'self', null=True, blank=True, on_delete=models.SET_NULL, related_name='replies'
    )
    original_post = models.ForeignKey(
        'self', null=True, blank=True, on_delete=models.SET_NULL, related_name='reposts'
    )

    visibility = models.CharField(max_length=15, choices=VISIBILITY_CHOICES, default='public')
    media = models.ManyToManyField('media.Media', blank=True, related_name='posts')
    hashtags = models.ManyToManyField(Hashtag, blank=True, related_name='posts')

    like_count = models.PositiveIntegerField(default=0)
    reply_count = models.PositiveIntegerField(default=0)
    repost_count = models.PositiveIntegerField(default=0)
    bookmark_count = models.PositiveIntegerField(default=0)
    view_count = models.PositiveIntegerField(default=0)

    is_deleted = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['author', '-created_at']),
            models.Index(fields=['parent_post', '-created_at']),
            models.Index(fields=['is_deleted', '-created_at']),
        ]

    def __str__(self):
        snippet = (self.content[:30] + '...') if len(self.content) > 30 else self.content
        return f"Post by @{self.author.username}: {snippet}"

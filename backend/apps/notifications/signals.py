import logging
from django.db.models.signals import post_save
from django.dispatch import receiver
from apps.accounts.models import Follow
from apps.interactions.models import Like
from apps.posts.models import Post
from .services import create_notification

logger = logging.getLogger(__name__)


def _safe_create_notification(**kwargs):
    try:
        create_notification(**kwargs)
    except Exception as exc:
        logger.warning("Notification dispatch failed (non-fatal): %s", exc)


@receiver(post_save, sender=Follow)
def notify_on_follow(sender, instance, created, **kwargs):
    if created and instance.follower_id != instance.following_id:
        _safe_create_notification(
            recipient=instance.following,
            sender=instance.follower,
            notification_type='follow',
            title=f"@{instance.follower.username} started following you",
            content="Started following your account.",
            link=f"/profile/{instance.follower.username}",
            metadata={'follower_id': str(instance.follower.id), 'username': instance.follower.username}
        )

@receiver(post_save, sender=Like)
def notify_on_like(sender, instance, created, **kwargs):
    if created and instance.post.author_id != instance.user_id:
        _safe_create_notification(
            recipient=instance.post.author,
            sender=instance.user,
            notification_type='like',
            title=f"@{instance.user.username} liked your post",
            content=instance.post.content[:80] if instance.post.content else "Liked your post",
            link=f"/post/{instance.post.id}",
            metadata={'post_id': str(instance.post.id)},
            post=instance.post
        )

@receiver(post_save, sender=Post)
def notify_on_post_interaction(sender, instance, created, **kwargs):
    if created:
        if instance.post_type == 'reply' and instance.parent_post and instance.parent_post.author_id != instance.author_id:
            _safe_create_notification(
                recipient=instance.parent_post.author,
                sender=instance.author,
                notification_type='reply',
                title=f"@{instance.author.username} replied to your post",
                content=instance.content[:80] if instance.content else "Replied to your post",
                link=f"/post/{instance.id}",
                metadata={'post_id': str(instance.id), 'parent_id': str(instance.parent_post.id)},
                post=instance
            )
        elif instance.post_type == 'repost' and instance.original_post and instance.original_post.author_id != instance.author_id:
            _safe_create_notification(
                recipient=instance.original_post.author,
                sender=instance.author,
                notification_type='repost',
                title=f"@{instance.author.username} reposted your post",
                content=instance.original_post.content[:80] if instance.original_post.content else "Reposted your post",
                link=f"/post/{instance.id}",
                metadata={'post_id': str(instance.id), 'original_id': str(instance.original_post.id)},
                post=instance
            )

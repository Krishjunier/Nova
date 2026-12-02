from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver
from .models import Post, Hashtag
from .utils import extract_hashtags

@receiver(post_save, sender=Post)
def post_saved_handler(sender, instance, created, **kwargs):
    if created:
        # Extract hashtags
        tags = extract_hashtags(instance.content)
        for tag_name in tags:
            tag, _ = Hashtag.objects.get_or_create(name=tag_name)
            instance.hashtags.add(tag)
            tag.post_count = tag.posts.filter(is_deleted=False).count()
            tag.save()

        # Update parent post reply count if this is a reply
        if instance.parent_post_id:
            parent = instance.parent_post
            parent.reply_count = parent.replies.filter(is_deleted=False).count()
            parent.save(update_fields=['reply_count'])

        # Update author post count
        author = instance.author
        author.post_count = author.posts.filter(is_deleted=False).count()
        author.save(update_fields=['post_count'])

@receiver(post_delete, sender=Post)
def post_deleted_handler(sender, instance, **kwargs):
    if instance.parent_post_id:
        parent = instance.parent_post
        parent.reply_count = parent.replies.filter(is_deleted=False).count()
        parent.save(update_fields=['reply_count'])

    author = instance.author
    author.post_count = author.posts.filter(is_deleted=False).count()
    author.save(update_fields=['post_count'])

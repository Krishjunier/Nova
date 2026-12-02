from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver
from .models import Like, Bookmark

@receiver(post_save, sender=Like)
def like_created_handler(sender, instance, created, **kwargs):
    if created:
        post = instance.post
        post.like_count = post.likes.count()
        post.save(update_fields=['like_count'])

@receiver(post_delete, sender=Like)
def like_deleted_handler(sender, instance, **kwargs):
    post = instance.post
    post.like_count = post.likes.count()
    post.save(update_fields=['like_count'])

@receiver(post_save, sender=Bookmark)
def bookmark_created_handler(sender, instance, created, **kwargs):
    if created:
        post = instance.post
        post.bookmark_count = post.bookmarks.count()
        post.save(update_fields=['bookmark_count'])

@receiver(post_delete, sender=Bookmark)
def bookmark_deleted_handler(sender, instance, **kwargs):
    post = instance.post
    post.bookmark_count = post.bookmarks.count()
    post.save(update_fields=['bookmark_count'])

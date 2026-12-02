from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver
from .models import Follow, User

@receiver(post_save, sender=Follow)
def increment_follow_counts(sender, instance, created, **kwargs):
    if created:
        User.objects.filter(id=instance.follower_id).update(following_count=Follow.objects.filter(follower_id=instance.follower_id).count())
        User.objects.filter(id=instance.following_id).update(follower_count=Follow.objects.filter(following_id=instance.following_id).count())

@receiver(post_delete, sender=Follow)
def decrement_follow_counts(sender, instance, **kwargs):
    User.objects.filter(id=instance.follower_id).update(following_count=Follow.objects.filter(follower_id=instance.follower_id).count())
    User.objects.filter(id=instance.following_id).update(follower_count=Follow.objects.filter(following_id=instance.following_id).count())

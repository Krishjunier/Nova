import uuid
from django.db import models
from django.conf import settings


class Report(models.Model):
    STATUS_CHOICES = (
        ('pending', 'Pending Review'),
        ('reviewed', 'Reviewed'),
        ('dismissed', 'Dismissed'),
    )

    REASON_CHOICES = (
        ('spam', 'Spam'),
        ('harassment', 'Harassment or Bullying'),
        ('hate_speech', 'Hate Speech'),
        ('violence', 'Violence or Threats'),
        ('misinformation', 'Misinformation'),
        ('other', 'Other'),
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='reports_filed')
    reported_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='reports_received')
    post = models.ForeignKey('posts.Post', null=True, blank=True, on_delete=models.SET_NULL, related_name='reports')
    message_id = models.CharField(max_length=128, null=True, blank=True)
    reason = models.CharField(max_length=30, choices=REASON_CHOICES)
    details = models.TextField(max_length=1000, blank=True)
    status = models.CharField(max_length=15, choices=STATUS_CHOICES, default='pending')
    resolution_notes = models.TextField(max_length=1000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"Report by {self.reporter.username} against {self.reported_user.username} ({self.reason})"


class Appeal(models.Model):
    STATUS_CHOICES = (
        ('pending', 'Pending Review'),
        ('approved', 'Approved'),
        ('denied', 'Denied'),
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    appellant = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='appeals_submitted')
    report = models.ForeignKey(Report, null=True, blank=True, on_delete=models.SET_NULL, related_name='appeals')
    post = models.ForeignKey('posts.Post', null=True, blank=True, on_delete=models.SET_NULL, related_name='appeals')
    explanation = models.TextField(max_length=1500)
    original_action = models.CharField(max_length=50, blank=True)
    original_reason = models.CharField(max_length=100, blank=True)
    status = models.CharField(max_length=15, choices=STATUS_CHOICES, default='pending')
    admin_notes = models.TextField(max_length=1000, blank=True)
    restoration_result = models.CharField(max_length=100, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='appeals_reviewed'
    )
    resolved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"Appeal {self.id} by {self.appellant.username} ({self.status})"

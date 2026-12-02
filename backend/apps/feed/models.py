import uuid
from django.db import models
from django.conf import settings


class GlobalNewsArticle(models.Model):
    """
    Common global news article store shared across all NOVA users.
    Each story is stored once with original publisher attribution and NOVA AI summary.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    url_hash = models.CharField(max_length=64, unique=True, db_index=True)
    headline_hash = models.CharField(max_length=64, db_index=True)
    cluster_id = models.CharField(max_length=64, db_index=True, blank=True)

    headline = models.CharField(max_length=500)
    nova_summary = models.TextField(blank=True)
    source_name = models.CharField(max_length=150)
    source_url = models.URLField(max_length=1000)
    source_logo = models.URLField(max_length=1000, blank=True)
    image_url = models.URLField(max_length=1000, blank=True)
    provider = models.CharField(max_length=50, default='rss')

    country = models.CharField(max_length=8, default='GL', db_index=True)
    country_name = models.CharField(max_length=80, default='Global')
    region = models.CharField(max_length=50, default='Global', db_index=True)
    category = models.CharField(max_length=50, default='world', db_index=True)
    subcategory = models.CharField(max_length=80, default='International Affairs')
    topic = models.CharField(max_length=120, blank=True)
    language = models.CharField(max_length=16, default='en', db_index=True)

    labels = models.JSONField(default=list)
    also_reported_by = models.JSONField(default=list)
    corroboration_count = models.PositiveIntegerField(default=1)
    importance_score = models.FloatField(default=0.5, db_index=True)
    is_breaking = models.BooleanField(default=False, db_index=True)
    is_trending = models.BooleanField(default=False, db_index=True)

    published_at = models.DateTimeField(db_index=True)
    ingested_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-published_at', '-id']
        indexes = [
            models.Index(fields=['-published_at', '-id']),
            models.Index(fields=['category', '-published_at']),
            models.Index(fields=['country', '-published_at']),
            models.Index(fields=['region', '-published_at']),
            models.Index(fields=['is_breaking', '-published_at']),
            models.Index(fields=['is_trending', '-published_at']),
        ]

    def __str__(self):
        return f"[{self.source_name}] {self.headline[:60]}"


class SavedNewsArticle(models.Model):
    """User-specific saved/bookmarked news stories (kept separate from common global feed)."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='saved_news_articles',
    )
    article = models.ForeignKey(
        GlobalNewsArticle,
        on_delete=models.CASCADE,
        related_name='saved_by_users',
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        unique_together = ('user', 'article')
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.user.username} saved {self.article_id}"


class NewsTranslation(models.Model):
    """
    Centralized, reusable AI translation cache for GlobalNewsArticle.
    Never stores separate copies per user; 10,000 users in the same language
    share one translation record.
    """
    STATUS_CHOICES = (
        ('completed', 'Completed'),
        ('pending', 'Pending'),
        ('failed', 'Failed'),
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    article = models.ForeignKey(
        GlobalNewsArticle,
        on_delete=models.CASCADE,
        related_name='translations',
    )
    language_code = models.CharField(max_length=16, db_index=True)
    translated_title = models.CharField(max_length=500, blank=True)
    translated_summary = models.TextField(blank=True)
    translated_category = models.CharField(max_length=80, blank=True)
    translation_status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='completed')
    translation_model = models.CharField(max_length=64, default='gemini-2.0-flash')
    translation_version = models.PositiveIntegerField(default=1)
    translated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('article', 'language_code', 'translation_version')
        indexes = [
            models.Index(fields=['article', 'language_code']),
        ]

    def __str__(self):
        return f"{self.article_id} [{self.language_code}] ({self.translation_status})"


class ScheduledBriefing(models.Model):
    """
    Scheduled global editorial briefings (Morning, Midday, Evening, Daily Recap)
    generated centrally from the common news pool and localized per user timezone/language.
    """
    EDITION_CHOICES = (
        ('morning', 'Global Morning Briefing'),
        ('midday', 'Midday Briefing'),
        ('evening', 'Evening Briefing'),
        ('recap', 'Daily Global Recap'),
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    edition = models.CharField(max_length=24, choices=EDITION_CHOICES, db_index=True)
    scheduled_for = models.DateTimeField(db_index=True)
    highlights = models.JSONField(default=list)
    audio_script = models.TextField(blank=True)
    story_ids = models.JSONField(default=list)
    translations = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-scheduled_for']

    def __str__(self):
        return f"{self.edition} @ {self.scheduled_for.isoformat()}"

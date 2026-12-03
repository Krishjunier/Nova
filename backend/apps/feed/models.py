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
    secondary_categories = models.JSONField(default=list, blank=True)
    classification_confidence = models.FloatField(default=0.8)
    topic = models.CharField(max_length=120, blank=True)
    language = models.CharField(max_length=16, default='en', db_index=True)

    video_url = models.URLField(max_length=1000, blank=True)
    video_embed_url = models.URLField(max_length=1000, blank=True)
    video_provider = models.CharField(max_length=50, blank=True)
    video_duration = models.CharField(max_length=32, blank=True)
    video_type = models.CharField(max_length=50, blank=True)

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


class NewsArticleLike(models.Model):
    """Database-enforced unique article like per NOVA user UUID."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='news_article_likes',
    )
    article = models.ForeignKey(
        GlobalNewsArticle,
        on_delete=models.CASCADE,
        related_name='likes',
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        unique_together = ('user', 'article')
        ordering = ['-created_at']


class NewsArticleRepost(models.Model):
    """Database-enforced unique article repost per NOVA user UUID."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='news_article_reposts',
    )
    article = models.ForeignKey(
        GlobalNewsArticle,
        on_delete=models.CASCADE,
        related_name='reposts',
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        unique_together = ('user', 'article')
        ordering = ['-created_at']


class NewsArticleComment(models.Model):
    """User comment or 1-level threaded reply on a GlobalNewsArticle."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    article = models.ForeignKey(
        GlobalNewsArticle,
        on_delete=models.CASCADE,
        related_name='comments',
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='news_article_comments',
    )
    parent = models.ForeignKey(
        'self',
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name='replies',
    )
    content = models.TextField(max_length=1000)
    is_deleted = models.BooleanField(default=False, db_index=True)
    is_moderated = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['article', 'parent', '-created_at']),
        ]


class NewsCommentLike(models.Model):
    """Database-enforced unique like on a NewsArticleComment per NOVA user UUID."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='news_comment_likes',
    )
    comment = models.ForeignKey(
        NewsArticleComment,
        on_delete=models.CASCADE,
        related_name='likes',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('user', 'comment')


class NewsArticleView(models.Model):
    """Deduplicated article impression per user UUID or anonymous viewer hash."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    article = models.ForeignKey(
        GlobalNewsArticle,
        on_delete=models.CASCADE,
        related_name='views',
    )
    viewer_key = models.CharField(max_length=128, db_index=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='news_article_views',
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        unique_together = ('article', 'viewer_key')


class NewsVideo(models.Model):
    """Common global multimedia video record linked to verified news/sports/institutional channels."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    article = models.ForeignKey(
        GlobalNewsArticle,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='videos',
    )
    video_url = models.URLField(max_length=1000, unique=True)
    embed_url = models.URLField(max_length=1000)
    title = models.CharField(max_length=500)
    thumbnail_url = models.URLField(max_length=1000, blank=True)
    provider = models.CharField(max_length=50, default='youtube', db_index=True)
    channel_name = models.CharField(max_length=150, blank=True)
    category = models.CharField(max_length=50, default='world', db_index=True)
    video_type = models.CharField(max_length=50, default='News Report', db_index=True)
    duration = models.CharField(max_length=32, blank=True)
    language = models.CharField(max_length=16, default='en', db_index=True)
    is_valid = models.BooleanField(default=True, db_index=True)
    published_at = models.DateTimeField(db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-published_at', '-id']
        indexes = [
            models.Index(fields=['category', '-published_at']),
            models.Index(fields=['video_type', '-published_at']),
        ]


class SportsMatchRecord(models.Model):
    """Structured live score, fixture, and result record from official/public sports data APIs."""
    STATUS_CHOICES = (
        ('scheduled', 'Scheduled'),
        ('live', 'Live'),
        ('halftime', 'Half-Time'),
        ('extra_time', 'Extra Time'),
        ('penalties', 'Penalties'),
        ('fulltime', 'Full-Time'),
        ('postponed', 'Postponed'),
        ('cancelled', 'Cancelled'),
    )

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    external_id = models.CharField(max_length=120, unique=True, db_index=True)
    sport = models.CharField(max_length=32, default='football', db_index=True)
    competition_code = models.CharField(max_length=64, db_index=True)
    competition_name = models.CharField(max_length=150)
    country = models.CharField(max_length=8, default='GL')
    is_womens = models.BooleanField(default=False, db_index=True)
    home_team = models.CharField(max_length=150)
    away_team = models.CharField(max_length=150)
    home_score = models.CharField(max_length=32, blank=True)
    away_score = models.CharField(max_length=32, blank=True)
    status = models.CharField(max_length=24, choices=STATUS_CHOICES, default='scheduled', db_index=True)
    status_detail = models.CharField(max_length=120, blank=True)
    kickoff_at = models.DateTimeField(db_index=True)
    venue = models.CharField(max_length=200, blank=True)
    scorers = models.JSONField(default=list, blank=True)
    stats = models.JSONField(default=dict, blank=True)
    provider = models.CharField(max_length=50, default='espn_public')
    source_url = models.URLField(max_length=1000, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['kickoff_at', '-id']
        indexes = [
            models.Index(fields=['sport', 'status', 'kickoff_at']),
            models.Index(fields=['competition_code', 'kickoff_at']),
        ]


class SportsStandingRecord(models.Model):
    """Structured league standings row per competition & season."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    competition_code = models.CharField(max_length=64, db_index=True)
    competition_name = models.CharField(max_length=150)
    sport = models.CharField(max_length=32, default='football', db_index=True)
    season = models.CharField(max_length=32, default='current')
    position = models.PositiveIntegerField(default=1)
    team_name = models.CharField(max_length=150)
    played = models.PositiveIntegerField(default=0)
    won = models.PositiveIntegerField(default=0)
    drawn = models.PositiveIntegerField(default=0)
    lost = models.PositiveIntegerField(default=0)
    goals_for = models.IntegerField(default=0)
    goals_against = models.IntegerField(default=0)
    goal_difference = models.IntegerField(default=0)
    points = models.IntegerField(default=0)
    qualification_status = models.CharField(max_length=80, blank=True)
    provider = models.CharField(max_length=50, default='espn_public')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('competition_code', 'team_name', 'season')
        ordering = ['competition_code', 'position']


class WeatherObservation(models.Model):
    """Structured real-time weather observation and 7-day forecast from Open-Meteo / official APIs."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    city = models.CharField(max_length=120, unique=True, db_index=True)
    country = models.CharField(max_length=8, default='GL')
    country_name = models.CharField(max_length=80, default='Global')
    region = models.CharField(max_length=50, default='Global')
    latitude = models.FloatField(default=0.0)
    longitude = models.FloatField(default=0.0)
    temperature_c = models.FloatField(default=0.0)
    apparent_temperature_c = models.FloatField(default=0.0)
    humidity_pct = models.IntegerField(default=0)
    wind_kph = models.FloatField(default=0.0)
    condition = models.CharField(max_length=120, default='Clear')
    weather_code = models.IntegerField(default=0)
    is_severe = models.BooleanField(default=False, db_index=True)
    alert_summary = models.CharField(max_length=240, blank=True)
    daily_forecast = models.JSONField(default=list, blank=True)
    observed_at = models.DateTimeField(db_index=True)
    provider = models.CharField(max_length=50, default='open_meteo')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-is_severe', 'city']

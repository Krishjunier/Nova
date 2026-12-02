from django.urls import path
from .nexus_views import (
    NexusNewsAskAIView,
    NexusNewsBookmarkToggleView,
    NexusNewsBriefingView,
    NexusNewsCoverageView,
    NexusNewsFeedView,
    NexusNewsHealthView,
    NexusNewsIngestView,
    NexusNewsMetadataView,
    NexusNewsScheduleView,
    NexusNewsTranslateView,
    NexusSavedNewsListView,
)

urlpatterns = [
    path("news/", NexusNewsFeedView.as_view(), name="nexus-news-feed"),
    path("news/ingest/", NexusNewsIngestView.as_view(), name="nexus-news-ingest"),
    path("news/meta/", NexusNewsMetadataView.as_view(), name="nexus-news-meta"),
    path("news/coverage/", NexusNewsCoverageView.as_view(), name="nexus-news-coverage"),
    path("news/health/", NexusNewsHealthView.as_view(), name="nexus-news-health"),
    path("news/briefing/", NexusNewsBriefingView.as_view(), name="nexus-news-briefing"),
    path("news/schedule/", NexusNewsScheduleView.as_view(), name="nexus-news-schedule"),
    path("news/saved/", NexusSavedNewsListView.as_view(), name="nexus-news-saved"),
    path("news/<uuid:article_id>/bookmark/", NexusNewsBookmarkToggleView.as_view(), name="nexus-news-bookmark"),
    path("news/<uuid:article_id>/ask/", NexusNewsAskAIView.as_view(), name="nexus-news-ask"),
    path("news/<uuid:article_id>/translate/", NexusNewsTranslateView.as_view(), name="nexus-news-translate"),
]

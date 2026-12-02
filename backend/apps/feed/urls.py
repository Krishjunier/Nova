from django.urls import path
from .views import (
    HomeFeedView, DiscoveryFeedView, TrendingHashtagsView, SuggestedUsersView,
    BotGenerateNewsView, BotStatusView,
    PersonalizedForYouFeedView, RecommendedCreatorsView, SimilarPostsView,
    UserInterestsView, PersonalizedTrendingView,
    ImpressionRecordView, FeedQualityMetricsView, PostNotInterestedView, PostHideView,
    CreatorAnalyticsView
)

urlpatterns = [
    path('home/', HomeFeedView.as_view(), name='feed-home'),
    path('for-you/', PersonalizedForYouFeedView.as_view(), name='feed-for-you'),
    path('personalized/', PersonalizedForYouFeedView.as_view(), name='feed-personalized'),
    path('discover/', DiscoveryFeedView.as_view(), name='feed-discover'),
    path('discovery/', DiscoveryFeedView.as_view(), name='feed-discovery'),
    path('trending/', TrendingHashtagsView.as_view(), name='feed-trending'),
    path('trending/personalized/', PersonalizedTrendingView.as_view(), name='feed-trending-personalized'),
    path('suggested/', SuggestedUsersView.as_view(), name='feed-suggested'),
    path('creators/recommended/', RecommendedCreatorsView.as_view(), name='feed-recommended-creators'),
    path('interests/', UserInterestsView.as_view(), name='feed-user-interests'),
    path('posts/<uuid:pk>/similar/', SimilarPostsView.as_view(), name='feed-post-similar'),
    path('posts/<uuid:pk>/not-interested/', PostNotInterestedView.as_view(), name='feed-post-not-interested'),
    path('posts/<uuid:pk>/hide/', PostHideView.as_view(), name='feed-post-hide'),
    path('impressions/', ImpressionRecordView.as_view(), name='feed-impressions'),
    path('metrics/', FeedQualityMetricsView.as_view(), name='feed-quality-metrics'),
    path('analytics/creator/', CreatorAnalyticsView.as_view(), name='feed-creator-analytics'),
    path('bot/generate/', BotGenerateNewsView.as_view(), name='feed-bot-generate'),
    path('bot/status/', BotStatusView.as_view(), name='feed-bot-status'),
]

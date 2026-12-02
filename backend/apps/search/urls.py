from django.urls import path
from .views import (
    SearchView,
    SearchHistoryView,
    SearchHistoryDetailView,
    TrendingTopicsView,
    SearchSuggestionsView,
    ExploreFeedView,
)

urlpatterns = [
    path('', SearchView.as_view(), name='search'),
    path('history/', SearchHistoryView.as_view(), name='search-history'),
    path('history/<str:pk>/', SearchHistoryDetailView.as_view(), name='search-history-detail'),
    path('trending/', TrendingTopicsView.as_view(), name='search-trending'),
    path('suggestions/', SearchSuggestionsView.as_view(), name='search-suggestions'),
    path('explore/', ExploreFeedView.as_view(), name='search-explore'),
]

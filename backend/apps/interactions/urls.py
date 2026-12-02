from django.urls import path
from .views import LikeToggleView, BookmarkToggleView, BookmarkListView

urlpatterns = [
    path('posts/<uuid:post_id>/like/', LikeToggleView.as_view(), name='like-toggle'),
    path('posts/<uuid:post_id>/bookmark/', BookmarkToggleView.as_view(), name='bookmark-toggle'),
    path('bookmarks/', BookmarkListView.as_view(), name='bookmark-list'),
]

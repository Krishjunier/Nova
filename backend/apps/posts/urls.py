from django.urls import path
from .views import (
    PostListCreateView, PostDetailView, PostRepliesListView,
    RepostToggleView, HashtagDetailView
)

urlpatterns = [
    path('', PostListCreateView.as_view(), name='post-list-create'),
    path('<uuid:pk>/', PostDetailView.as_view(), name='post-detail'),
    path('<uuid:post_id>/replies/', PostRepliesListView.as_view(), name='post-replies'),
    path('<uuid:post_id>/repost/', RepostToggleView.as_view(), name='post-repost'),
    path('hashtag/<str:tag>/', HashtagDetailView.as_view(), name='hashtag-detail'),
]

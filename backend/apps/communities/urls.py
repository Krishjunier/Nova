from django.urls import path
from .views import CommunityListCreateView, CommunityDetailView, CommunityJoinToggleView

urlpatterns = [
    path('', CommunityListCreateView.as_view(), name='community-list-create'),
    path('<slug:slug>/', CommunityDetailView.as_view(), name='community-detail'),
    path('<slug:slug>/join/', CommunityJoinToggleView.as_view(), name='community-join-toggle'),
]

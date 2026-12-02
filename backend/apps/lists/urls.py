from django.urls import path
from .views import ListListCreateView, ListDetailView, ListMemberToggleView, ListFeedView

urlpatterns = [
    path('', ListListCreateView.as_view(), name='list-list-create'),
    path('<uuid:pk>/', ListDetailView.as_view(), name='list-detail'),
    path('<uuid:pk>/members/<str:username>/', ListMemberToggleView.as_view(), name='list-member-toggle'),
    path('<uuid:pk>/feed/', ListFeedView.as_view(), name='list-feed'),
]

from django.urls import path
from .views import (
    NotificationListView,
    NotificationGroupedListView,
    NotificationDigestView,
    NotificationUnreadCountView,
    NotificationMarkReadView,
    NotificationMarkDeliveredView,
    NotificationMarkAllReadView,
    NotificationAnalyticsView,
    NotificationPreferencesView,
    PushSubscribeView,
    NotificationSSEView,
)

urlpatterns = [
    path('', NotificationListView.as_view(), name='notification-list'),
    path('grouped/', NotificationGroupedListView.as_view(), name='notification-grouped'),
    path('digest/', NotificationDigestView.as_view(), name='notification-digest'),
    path('analytics/', NotificationAnalyticsView.as_view(), name='notification-analytics'),
    path('unread-count/', NotificationUnreadCountView.as_view(), name='notification-unread-count'),
    path('stream/', NotificationSSEView.as_view(), name='notification-stream'),
    path('read-all/', NotificationMarkAllReadView.as_view(), name='notification-read-all'),
    path('preferences/', NotificationPreferencesView.as_view(), name='notification-preferences'),
    path('push/subscribe/', PushSubscribeView.as_view(), name='notification-push-subscribe'),
    path('<str:pk>/read/', NotificationMarkReadView.as_view(), name='notification-read'),
    path('<str:pk>/delivered/', NotificationMarkDeliveredView.as_view(), name='notification-delivered'),
]

from django.urls import path
from .views import (
    ConversationListCreateView,
    ConversationDetailView,
    MessageListCreateView,
    MessageDetailView,
    PollVoteView,
    EventRsvpView,
    ReactionView,
    AiImageGenerateView,
    ConversationRequestsCountView,
    ConversationAcceptView,
    ConversationRejectView,
    ConversationBlockView,
    UserPresenceDetailView,
    UserPresenceSettingsView,
)

urlpatterns = [
    path('presence/settings/', UserPresenceSettingsView.as_view(), name='user-presence-settings'),
    path('presence/<str:username>/', UserPresenceDetailView.as_view(), name='user-presence-detail'),
    path('requests/count/', ConversationRequestsCountView.as_view(), name='conversation-requests-count'),
    path('conversations/', ConversationListCreateView.as_view(), name='conversation-list-create'),
    path('conversations/<str:pk>/', ConversationDetailView.as_view(), name='conversation-detail'),
    path('conversations/<str:pk>/accept/', ConversationAcceptView.as_view(), name='conversation-accept'),
    path('conversations/<str:pk>/reject/', ConversationRejectView.as_view(), name='conversation-reject'),
    path('conversations/<str:pk>/block/', ConversationBlockView.as_view(), name='conversation-block'),
    path('conversations/<str:conversation_id>/messages/', MessageListCreateView.as_view(), name='message-list-create'),
    path('conversations/<str:conversation_id>/messages/<str:message_id>/', MessageDetailView.as_view(), name='message-detail'),
    path('conversations/<str:conversation_id>/messages/<str:message_id>/vote/', PollVoteView.as_view(), name='poll-vote'),
    path('conversations/<str:conversation_id>/messages/<str:message_id>/rsvp/', EventRsvpView.as_view(), name='event-rsvp'),
    path('conversations/<str:conversation_id>/messages/<str:message_id>/react/', ReactionView.as_view(), name='reaction'),
    path('ai_image/', AiImageGenerateView.as_view(), name='ai-image-generate'),
]

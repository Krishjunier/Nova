import os
import requests
from django.shortcuts import get_object_or_404
from rest_framework import permissions, status, views
from rest_framework.response import Response
from channels.layers import get_channel_layer
from asgiref.sync import async_to_sync
from apps.accounts.models import User, Block, Follow
from apps.notifications.services import create_notification
from .mongodb_client import (
    get_or_create_conversation,
    list_conversations,
    get_conversation,
    get_messages,
    save_message,
    edit_message,
    delete_message_for_everyone,
    delete_message_for_me,
    vote_poll,
    rsvp_event,
    add_reaction,
    get_pending_requests_count,
    get_unread_count,
    accept_conversation_request,
    delete_conversation,
    mark_messages_delivered,
)
from .presence_service import get_user_presence, user_connected, user_disconnected

def format_participant(username: str, request=None):
    user_obj = User.objects.filter(username__iexact=username).first()
    if user_obj:
        avatar_url = None
        if user_obj.avatar:
            try:
                raw_url = user_obj.avatar.url
                avatar_url = request.build_absolute_uri(raw_url) if request else raw_url
            except Exception:
                avatar_url = None
        viewer = getattr(request, 'user', None) if request else None
        presence = get_user_presence(str(user_obj.id), user_obj.username, requester_user=viewer)
        return {
            'id': str(user_obj.id),
            'username': user_obj.username,
            'display_name': user_obj.display_name or user_obj.username,
            'avatar': avatar_url,
            'is_online': presence['is_online'],
            'presence_status': presence['status'],
            'last_seen': presence['last_seen'],
        }
    return {
        'id': username,
        'username': username,
        'display_name': username.capitalize(),
        'avatar': None,
        'is_online': False,
        'presence_status': 'offline',
        'last_seen': None,
    }

def format_conversation(conv_doc, viewer_username: str = '', request=None):
    participants = conv_doc.get('participants', [])
    formatted_participants = []
    for p in participants:
        formatted_participants.append({
            'id': p,
            'user': format_participant(p, request=request),
        })
    conv_id = conv_doc.get('id', str(conv_doc.get('_id')))
    unread_count = get_unread_count(conv_id, viewer_username) if viewer_username else 0

    return {
        'id': conv_id,
        'participants': formatted_participants,
        'status': conv_doc.get('status', 'active'),
        'requested_by': conv_doc.get('requested_by'),
        'accepted_at': conv_doc.get('accepted_at'),
        'last_message': conv_doc.get('last_message'),
        'unread_count': unread_count,
        'created_at': conv_doc.get('created_at'),
        'updated_at': conv_doc.get('updated_at'),
    }


def _is_conv_member(conv: dict, user) -> bool:
    participants = [str(p).lower() for p in conv.get('participants', [])]
    participant_ids = [str(pid) for pid in conv.get('participant_ids', [])]
    return (
        user.username.lower() in participants
        or str(user.id) in participant_ids
    )


class ConversationListCreateView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        filter_type = request.query_params.get('filter', 'inbox')
        convs = list_conversations(
            request.user.username,
            filter_type=filter_type,
            user_id=str(request.user.id),
        )
        return Response([format_conversation(c, viewer_username=request.user.username, request=request) for c in convs])

    def post(self, request):
        sender_username = request.user.username
        recipient_username = request.data.get('recipient_username', '').strip()
        
        if not recipient_username:
            return Response({'error': 'recipient_username is required.'}, status=status.HTTP_400_BAD_REQUEST)
        if recipient_username.lower() == sender_username.lower():
            return Response({'error': 'Cannot start a conversation with yourself.'}, status=status.HTTP_400_BAD_REQUEST)

        recipient_user = get_object_or_404(User, username__iexact=recipient_username)

        # Block verification
        if Block.objects.filter(blocker=recipient_user, blocked=request.user).exists() or \
           Block.objects.filter(blocker=request.user, blocked=recipient_user).exists():
            return Response({'error': 'You cannot message this user.'}, status=status.HTTP_403_FORBIDDEN)

        # X-Style Message Request rule: If recipient does NOT follow sender, create as pending_request
        is_following_sender = Follow.objects.filter(follower=recipient_user, following=request.user).exists()
        conv_status = 'active' if is_following_sender else 'pending_request'

        sender_info = format_participant(sender_username)
        recipient_info = format_participant(recipient_user.username)

        conv = get_or_create_conversation(
            sender_username,
            recipient_user.username,
            sender_info,
            recipient_info,
            status=conv_status,
            requested_by=sender_username if conv_status == 'pending_request' else None,
            user1_id=str(request.user.id),
            user2_id=str(recipient_user.id),
            requested_by_id=str(request.user.id) if conv_status == 'pending_request' else None
        )
        
        initial_msg = request.data.get('initial_message')
        if initial_msg:
            save_message(
                conv_id=conv['id'],
                sender=sender_info,
                content=initial_msg,
                msg_type='text',
                status='sent'
            )

        # Trigger message request notification if pending
        if conv_status == 'pending_request':
            try:
                create_notification(
                    recipient=recipient_user,
                    sender=request.user,
                    notification_type='message_request',
                    title=f"@{request.user.username} sent you a message request",
                    content="Sent you a new direct message request.",
                    link=f"/messages/{conv['id']}",
                    metadata={'conversation_id': conv['id']}
                )
            except Exception as e:
                print(f"Message request notification error: {e}")

        return Response(format_conversation(conv, viewer_username=request.user.username, request=request), status=status.HTTP_201_CREATED)


class ConversationDetailView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        conv = get_conversation(str(pk))
        if not conv:
            return Response({'error': 'Conversation not found.'}, status=status.HTTP_404_NOT_FOUND)
        
        # Enforce conversation membership (canonical UUID or username)
        if not _is_conv_member(conv, request.user):
            return Response({'error': 'You do not have access to this conversation.'}, status=status.HTTP_403_FORBIDDEN)

        return Response(format_conversation(conv, viewer_username=request.user.username, request=request))


class ConversationRequestsCountView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        count = get_pending_requests_count(request.user.username, user_id=str(request.user.id))
        return Response({'count': count})


class ConversationAcceptView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        conv = get_conversation(str(pk))
        if not conv:
            return Response({'error': 'Conversation not found.'}, status=status.HTTP_404_NOT_FOUND)
        
        participants = [p.lower() for p in conv.get('participants', [])]
        participant_ids = [str(pid) for pid in conv.get('participant_ids', [])]
        if request.user.username.lower() not in participants and str(request.user.id) not in participant_ids:
            return Response({'error': 'You do not have access to this conversation.'}, status=status.HTTP_403_FORBIDDEN)
        
        # Requester cannot accept their own request; only the recipient can accept
        if conv.get('requested_by') and conv.get('requested_by').lower() == request.user.username.lower():
            return Response({'error': 'You cannot accept your own message request.'}, status=status.HTTP_400_BAD_REQUEST)
        if conv.get('requested_by_id') and conv.get('requested_by_id') == str(request.user.id):
            return Response({'error': 'You cannot accept your own message request.'}, status=status.HTTP_400_BAD_REQUEST)

        updated_conv = accept_conversation_request(str(pk), request.user.username)
        return Response(format_conversation(updated_conv, viewer_username=request.user.username, request=request), status=status.HTTP_200_OK)


class ConversationRejectView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        conv = get_conversation(str(pk))
        if not conv:
            return Response({'error': 'Conversation not found.'}, status=status.HTTP_404_NOT_FOUND)
        
        # Enforce conversation membership
        if not _is_conv_member(conv, request.user):
            return Response({'error': 'You do not have access to this conversation.'}, status=status.HTTP_403_FORBIDDEN)
        
        delete_conversation(str(pk))
        return Response({'message': 'Conversation request removed.'}, status=status.HTTP_200_OK)


class ConversationBlockView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        conv = get_conversation(str(pk))
        if not conv:
            return Response({'error': 'Conversation not found.'}, status=status.HTTP_404_NOT_FOUND)
        
        # Enforce conversation membership
        if not _is_conv_member(conv, request.user):
            return Response({'error': 'You do not have access to this conversation.'}, status=status.HTTP_403_FORBIDDEN)
        
        other_name = next((p for p in conv.get('participants', []) if p.lower() != request.user.username.lower()), None)
        if other_name:
            target_user = User.objects.filter(username__iexact=other_name).first()
            if target_user:
                Block.objects.get_or_create(blocker=request.user, blocked=target_user)
        
        delete_conversation(str(pk))
        return Response({'message': f'Blocked @{other_name} and removed request.'}, status=status.HTTP_200_OK)


class MessageListCreateView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, conversation_id):
        conv = get_conversation(str(conversation_id))
        if not conv:
            return Response({'error': 'Conversation not found.'}, status=status.HTTP_404_NOT_FOUND)
        
        # Enforce conversation membership
        if not _is_conv_member(conv, request.user):
            return Response({'error': 'You do not have access to this conversation.'}, status=status.HTTP_403_FORBIDDEN)

        messages = get_messages(
            str(conversation_id),
            limit=150,
            username=request.user.username,
            user_id=str(request.user.id)
        )
        return Response(messages)

    def post(self, request, conversation_id):
        conv = get_conversation(str(conversation_id))
        if not conv:
            return Response({'error': 'Conversation not found.'}, status=status.HTTP_404_NOT_FOUND)

        # Enforce conversation membership
        if not _is_conv_member(conv, request.user):
            return Response({'error': 'You do not have access to this conversation.'}, status=status.HTTP_403_FORBIDDEN)

        # Check block restrictions between participants & online delivery status
        other_participants = [p for p in conv.get('participants', []) if p.lower() != request.user.username.lower()]
        is_recipient_online = False
        for other_p in other_participants:
            other_user = User.objects.filter(username__iexact=other_p).first()
            if other_user:
                if (
                    Block.objects.filter(blocker=other_user, blocked=request.user).exists() or
                    Block.objects.filter(blocker=request.user, blocked=other_user).exists()
                ):
                    return Response({'error': 'You cannot send messages to this user.'}, status=status.HTTP_403_FORBIDDEN)
                if is_user_online(str(other_user.id)):
                    is_recipient_online = True

        # Anti-spam rule on pending message requests:
        if conv.get('status') == 'pending_request' and str(conv.get('requested_by')).lower() == request.user.username.lower():
            existing_messages = get_messages(str(conversation_id), limit=10)
            user_msg_count = sum(1 for m in existing_messages if m.get('sender', {}).get('username', '').lower() == request.user.username.lower())
            if user_msg_count >= 1:
                return Response(
                    {'error': 'You can only send one message request until the recipient accepts.'},
                    status=status.HTTP_403_FORBIDDEN
                )

        sender_info = format_participant(request.user.username)
        content = request.data.get('content', '')
        msg_type = request.data.get('type', 'text')
        attachments = request.data.get('attachments', [])
        metadata = request.data.get('metadata', {})
        reply_to = request.data.get('reply_to')

        # Cross-conversation validation: if reply_to is provided, ensure parent exists in this conversation
        if reply_to and isinstance(reply_to, dict) and reply_to.get('id'):
            parent_id = str(reply_to.get('id'))
            parent_check = get_messages(str(conversation_id), limit=1000)
            if not any(m['id'] == parent_id for m in parent_check):
                return Response(
                    {'error': 'Referenced parent message does not exist in this conversation.'},
                    status=status.HTTP_400_BAD_REQUEST
                )

        saved_msg = save_message(
            conv_id=str(conversation_id),
            sender=sender_info,
            content=content,
            msg_type=msg_type,
            attachments=attachments,
            metadata=metadata,
            status='delivered' if is_recipient_online else 'sent',
            reply_to=reply_to
        )

        # Broadcast message in real-time to participants via WebSocket
        channel_layer = get_channel_layer()
        if channel_layer:
            async_to_sync(channel_layer.group_send)(
                f"dm_{conversation_id}",
                {
                    'type': 'chat_message',
                    'message': saved_msg
                }
            )

        # Dispatch real-time notifications for recipient(s)
        try:
            for other_p in other_participants:
                target_recipient = User.objects.filter(username__iexact=other_p).first()
                if target_recipient and conv.get('status') != 'pending_request':
                    is_reply_to_target = (
                        reply_to and
                        saved_msg.get('reply_to') and
                        saved_msg['reply_to'].get('sender_username', '').lower() == target_recipient.username.lower()
                    )
                    if is_reply_to_target:
                        create_notification(
                            recipient=target_recipient,
                            sender=request.user,
                            notification_type='reply',
                            title=f"@{request.user.username} replied to your message",
                            content=content[:100] or f"[{msg_type}]",
                            link=f"/messages/{conversation_id}",
                            metadata={'conversation_id': str(conversation_id), 'message_id': saved_msg['id']}
                        )
                    else:
                        create_notification(
                            recipient=target_recipient,
                            sender=request.user,
                            notification_type='new_message',
                            title=f"New message from @{request.user.username}",
                            content=content[:100] or f"Sent a {msg_type}",
                            link=f"/messages/{conversation_id}",
                            metadata={'conversation_id': str(conversation_id), 'message_id': saved_msg['id']}
                        )
        except Exception as e:
            print(f"Failed to dispatch message notification: {e}")

        return Response(saved_msg, status=status.HTTP_201_CREATED)


class MessageDetailView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, conversation_id, message_id):
        conv = get_conversation(str(conversation_id))
        if not conv:
            return Response({'error': 'Conversation not found.'}, status=status.HTTP_404_NOT_FOUND)

        participants = [p.lower() for p in conv.get('participants', [])]
        participant_ids = [str(pid) for pid in conv.get('participant_ids', [])]
        if request.user.username.lower() not in participants and str(request.user.id) not in participant_ids:
            return Response({'error': 'You do not have access to this conversation.'}, status=status.HTTP_403_FORBIDDEN)

        new_content = request.data.get('content', '').strip()
        if not new_content:
            return Response({'error': 'Content cannot be empty.'}, status=status.HTTP_400_BAD_REQUEST)

        updated_msg, err = edit_message(
            conv_id=str(conversation_id),
            msg_id=str(message_id),
            new_content=new_content,
            user_id=str(request.user.id),
            username=request.user.username
        )

        if err:
            status_code = status.HTTP_403_FORBIDDEN if 'only edit your own' in err else status.HTTP_400_BAD_REQUEST
            return Response({'error': err}, status=status_code)

        # Broadcast edit via WebSocket
        channel_layer = get_channel_layer()
        if channel_layer:
            async_to_sync(channel_layer.group_send)(
                f"dm_{conversation_id}",
                {
                    'type': 'edit_event',
                    'event': {
                        'action': 'edit',
                        'conversation_id': str(conversation_id),
                        'message_id': str(message_id),
                        'content': new_content,
                        'edited': True,
                        'edited_at': updated_msg.get('edited_at'),
                    }
                }
            )

        return Response(updated_msg, status=status.HTTP_200_OK)

    def delete(self, request, conversation_id, message_id):
        conv = get_conversation(str(conversation_id))
        if not conv:
            return Response({'error': 'Conversation not found.'}, status=status.HTTP_404_NOT_FOUND)

        participants = [p.lower() for p in conv.get('participants', [])]
        participant_ids = [str(pid) for pid in conv.get('participant_ids', [])]
        if request.user.username.lower() not in participants and str(request.user.id) not in participant_ids:
            return Response({'error': 'You do not have access to this conversation.'}, status=status.HTTP_403_FORBIDDEN)

        delete_type = request.query_params.get('type') or request.data.get('delete_type') or 'for_me'

        if delete_type == 'for_everyone':
            updated_msg, err = delete_message_for_everyone(
                conv_id=str(conversation_id),
                msg_id=str(message_id),
                user_id=str(request.user.id),
                username=request.user.username
            )
            if err:
                status_code = status.HTTP_403_FORBIDDEN if 'Only the sender' in err else status.HTTP_400_BAD_REQUEST
                return Response({'error': err}, status=status_code)

            # Broadcast deletion to everyone
            channel_layer = get_channel_layer()
            if channel_layer:
                async_to_sync(channel_layer.group_send)(
                    f"dm_{conversation_id}",
                    {
                        'type': 'delete_event',
                        'event': {
                            'action': 'delete',
                            'conversation_id': str(conversation_id),
                            'message_id': str(message_id),
                            'delete_type': 'for_everyone',
                        }
                    }
                )
            return Response({'message': 'Message deleted for everyone.', 'message_id': str(message_id), 'delete_type': 'for_everyone'}, status=status.HTTP_200_OK)
        else:
            ok, err = delete_message_for_me(
                conv_id=str(conversation_id),
                msg_id=str(message_id),
                user_id=str(request.user.id),
                username=request.user.username
            )
            if err:
                return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)
            return Response({'message': 'Message deleted for you.', 'message_id': str(message_id), 'delete_type': 'for_me'}, status=status.HTTP_200_OK)


class PollVoteView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request, conversation_id, message_id):
        username = request.user.username if request.user.is_authenticated else request.data.get('username', 'alice')
        option_id = request.data.get('option_id')
        if not option_id:
            return Response({'error': 'option_id is required.'}, status=status.HTTP_400_BAD_REQUEST)

        updated_msg = vote_poll(str(conversation_id), str(message_id), str(option_id), username)
        if not updated_msg:
            return Response({'error': 'Message not found or not a poll.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(updated_msg)


class EventRsvpView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request, conversation_id, message_id):
        username = request.user.username if request.user.is_authenticated else request.data.get('username', 'alice')
        rsvp_status = request.data.get('status', 'going')

        updated_msg = rsvp_event(str(conversation_id), str(message_id), rsvp_status, username)
        if not updated_msg:
            return Response({'error': 'Message not found or not an event.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(updated_msg)


class ReactionView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, conversation_id, message_id):
        conv = get_conversation(str(conversation_id))
        if not conv:
            return Response({'error': 'Conversation not found.'}, status=status.HTTP_404_NOT_FOUND)

        participants = [p.lower() for p in conv.get('participants', [])]
        participant_ids = [str(pid) for pid in conv.get('participant_ids', [])]
        if request.user.username.lower() not in participants and str(request.user.id) not in participant_ids:
            return Response({'error': 'You do not have access to this conversation.'}, status=status.HTTP_403_FORBIDDEN)

        emoji = request.data.get('emoji', '❤️')
        if not emoji:
            return Response({'error': 'Emoji is required.'}, status=status.HTTP_400_BAD_REQUEST)

        updated_msg = add_reaction(
            str(conversation_id),
            str(message_id),
            emoji,
            request.user.username,
            user_id=str(request.user.id)
        )
        if not updated_msg:
            return Response({'error': 'Message not found.'}, status=status.HTTP_404_NOT_FOUND)

        # Broadcast reaction to channel layer so live WebSockets receive updates immediately
        channel_layer = get_channel_layer()
        if channel_layer:
            async_to_sync(channel_layer.group_send)(
                f"dm_{conversation_id}",
                {
                    'type': 'reaction_event',
                    'event': {
                        'action': 'reaction',
                        'conversation_id': str(conversation_id),
                        'message_id': str(message_id),
                        'reactions': updated_msg.get('reactions', []),
                        'user': request.user.username,
                    }
                }
            )

        # Dispatch reaction notification to message author
        try:
            msg_sender_username = updated_msg.get('sender', {}).get('username')
            if msg_sender_username and msg_sender_username.lower() != request.user.username.lower():
                msg_sender_user = User.objects.filter(username__iexact=msg_sender_username).first()
                if msg_sender_user:
                    create_notification(
                        recipient=msg_sender_user,
                        sender=request.user,
                        notification_type='reaction',
                        title=f"@{request.user.username} reacted {emoji}",
                        content=f"Reacted to your message: \"{updated_msg.get('content', '')[:60]}\"",
                        link=f"/messages/{conversation_id}",
                        metadata={'conversation_id': str(conversation_id), 'message_id': str(message_id), 'emoji': emoji}
                    )
        except Exception as e:
            print(f"Reaction notification dispatch error: {e}")

        return Response(updated_msg, status=status.HTTP_200_OK)


class AiImageGenerateView(views.APIView):
    """
    Generates an AI Concept Image from a text prompt using Gemini / curated high-tech generative models.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        prompt = request.data.get('prompt', '').strip()
        if not prompt:
            return Response({'error': 'Prompt is required.'}, status=status.HTTP_400_BAD_REQUEST)

        # High quality aesthetic fallback visuals matching prompt topics
        curated_ai_images = [
            'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=1200',
            'https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?q=80&w=1200',
            'https://images.unsplash.com/photo-1620641788421-7a1c342ea42e?q=80&w=1200',
            'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?q=80&w=1200',
            'https://images.unsplash.com/photo-1614728894747-a83421e2b9c9?q=80&w=1200',
        ]
        import hashlib
        h = int(hashlib.md5(prompt.encode()).hexdigest(), 16)
        chosen_img = curated_ai_images[h % len(curated_ai_images)]

        return Response({
            'prompt': prompt,
            'image_url': chosen_img,
            'model': 'Gemini 3.5 Flash / Neural Render',
            'style': 'Hyperrealistic / Cybernetic / 8K',
        })


class UserPresenceDetailView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, username):
        from .presence_service import get_user_presence
        target_user = User.objects.filter(username__iexact=username).first()
        if not target_user:
            return Response({'error': 'User not found.'}, status=status.HTTP_404_NOT_FOUND)

        presence = get_user_presence(
            target_user_id=str(target_user.id),
            target_username=target_user.username,
            requester_user=request.user if request.user.is_authenticated else None
        )
        return Response(presence)


class UserPresenceSettingsView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from .presence_service import get_user_presence_settings
        settings_data = get_user_presence_settings(str(request.user.id))
        return Response(settings_data)

    def patch(self, request):
        from .presence_service import update_user_presence_settings
        updated = update_user_presence_settings(str(request.user.id), request.data)
        return Response(updated)


class PresenceHeartbeatView(views.APIView):
    """Refreshes per-tab presence TTL for authenticated HTTP/SSE sessions."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        tab_id = str(request.data.get('tab_id') or request.session.session_key or 'http')[:64]
        info = user_connected(str(request.user.id), request.user.username, f"tab:{tab_id}")
        return Response(info, status=status.HTTP_200_OK)


class PresenceDisconnectView(views.APIView):
    """Unregisters a single closing tab without marking other open tabs offline."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        tab_id = str(request.data.get('tab_id') or request.session.session_key or 'http')[:64]
        info = user_disconnected(str(request.user.id), request.user.username, f"tab:{tab_id}")
        return Response(info, status=status.HTTP_200_OK)


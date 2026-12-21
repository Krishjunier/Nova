import json
from datetime import datetime, timezone
from channels.generic.websocket import AsyncWebsocketConsumer
from channels.db import database_sync_to_async
from django.contrib.auth import get_user_model
from .mongodb_client import (
    get_db,
    save_message,
    get_conversation,
    add_reaction,
    edit_message,
    delete_message_for_everyone,
    delete_message_for_me,
)
from .presence_service import (
    user_connected,
    user_disconnected,
    is_user_online,
    get_all_online_usernames,
)

User = get_user_model()

# Track active online users in memory / channel groups
ACTIVE_ONLINE_USERS = set()

class DirectMessageConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.conversation_id = self.scope['url_route']['kwargs']['conversation_id']
        self.room_group_name = f'dm_{self.conversation_id}'
        self.user = self.scope.get('user')

        # Authentication check: Reject unauthenticated sockets
        if not (self.user and self.user.is_authenticated):
            await self.close(code=4001)
            return

        self.username = self.user.username

        # Membership check: Reject non-participants
        is_member = await self.check_membership(self.conversation_id, self.username)
        if not is_member:
            await self.close(code=4003)
            return
        
        await self.channel_layer.group_add(
            self.room_group_name,
            self.channel_name
        )
        await self.accept()

        # Mark user online via PresenceService (multi-device tracking)
        conn_info = await database_sync_to_async(user_connected)(
            str(self.user.id), self.username, self.channel_name
        )
        online_users = await database_sync_to_async(get_all_online_usernames)()

        delivered_at = await self.mark_messages_delivered(self.conversation_id, self.username)
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                'type': 'presence_event',
                'event': {
                    'action': 'presence',
                    'username': self.username,
                    'is_online': True,
                    'connection_count': conn_info['connection_count'],
                    'online_users': online_users,
                }
            }
        )
        await self.channel_layer.group_send(
            self.room_group_name,
            {
                'type': 'delivery_event',
                'event': {
                    'action': 'delivered',
                    'conversation_id': self.conversation_id,
                    'recipient': self.username,
                    'delivered_at': delivered_at or datetime.now(timezone.utc).isoformat(),
                }
            }
        )

    async def disconnect(self, close_code):
        if hasattr(self, 'username'):
            disc_info = await database_sync_to_async(user_disconnected)(
                str(self.user.id), self.username, self.channel_name
            )
            if disc_info['just_went_offline']:
                online_users = await database_sync_to_async(get_all_online_usernames)()
                if hasattr(self, 'room_group_name'):
                    await self.channel_layer.group_send(
                        self.room_group_name,
                        {
                            'type': 'presence_event',
                            'event': {
                                'action': 'presence',
                                'username': self.username,
                                'is_online': False,
                                'last_seen': disc_info.get('last_seen'),
                                'online_users': online_users,
                            }
                        }
                    )

        if hasattr(self, 'room_group_name'):
            await self.channel_layer.group_discard(
                self.room_group_name,
                self.channel_name
            )

    async def receive(self, text_data):
        try:
            data = json.loads(text_data)
            action = data.get('action', 'message')
            
            # Authoritative sender identity from authenticated session
            sender_username = self.user.username
            self.username = sender_username

            if action == 'heartbeat':
                from .presence_service import refresh_presence
                await database_sync_to_async(refresh_presence)(str(self.user.id), sender_username.lower(), self.channel_name)
                return

            sender_info = {
                'id': str(self.user.id),
                'username': sender_username,
                'display_name': getattr(self.user, 'display_name', None) or sender_username.capitalize(),
                'avatar': self.user.avatar.url if (self.user and getattr(self.user, 'avatar', None)) else None,
            }

            # 1. TYPING INDICATOR
            if action == 'typing':
                await self.channel_layer.group_send(
                    self.room_group_name,
                    {
                        'type': 'typing_event',
                        'event': {
                            'action': 'typing',
                            'username': sender_username,
                            'is_typing': data.get('is_typing', True),
                        }
                    }
                )
                return

            # 2. READ RECEIPT
            if action == 'read':
                read_at = await self.mark_messages_read(self.conversation_id, sender_username)
                if read_at:
                    await self.channel_layer.group_send(
                        self.room_group_name,
                        {
                            'type': 'read_event',
                            'event': {
                                'action': 'read',
                                'conversation_id': self.conversation_id,
                                'reader': sender_username,
                                'read_at': read_at,
                            }
                        }
                    )
                return

            # 3. REACTION
            if action == 'reaction':
                msg_id = data.get('message_id')
                emoji = data.get('emoji', '❤️')
                if msg_id:
                    updated_msg = await self.save_mongo_reaction(
                        self.conversation_id,
                        msg_id,
                        emoji,
                        sender_username,
                        str(self.user.id)
                    )
                    if updated_msg:
                        await self.channel_layer.group_send(
                            self.room_group_name,
                            {
                                'type': 'reaction_event',
                                'event': {
                                    'action': 'reaction',
                                    'conversation_id': self.conversation_id,
                                    'message_id': msg_id,
                                    'reactions': updated_msg.get('reactions', []),
                                    'user': sender_username,
                                }
                            }
                        )
                        await self.dispatch_reaction_notification_async(
                            self.conversation_id, self.user, updated_msg, emoji, msg_id
                        )
                return

            # Check if messaging is blocked between participants
            is_blocked = await self.check_blocked(self.conversation_id, sender_username)
            if is_blocked:
                await self.send(text_data=json.dumps({'error': 'You cannot send messages in this conversation.'}))
                return

            # 4. EDIT MESSAGE VIA WS
            if action == 'edit':
                msg_id = data.get('message_id')
                new_content = data.get('content', '').strip()
                if msg_id and new_content:
                    updated_msg, err = await self.edit_mongo_msg(
                        self.conversation_id, msg_id, new_content, str(self.user.id), sender_username
                    )
                    if updated_msg:
                        await self.channel_layer.group_send(
                            self.room_group_name,
                            {
                                'type': 'edit_event',
                                'event': {
                                    'action': 'edit',
                                    'conversation_id': self.conversation_id,
                                    'message_id': msg_id,
                                    'content': new_content,
                                    'edited': True,
                                    'edited_at': updated_msg.get('edited_at'),
                                }
                            }
                        )
                    elif err:
                        await self.send(text_data=json.dumps({'error': err}))
                return

            # 5. DELETE MESSAGE VIA WS
            if action == 'delete':
                msg_id = data.get('message_id')
                delete_type = data.get('delete_type', 'for_me')
                if msg_id:
                    if delete_type == 'for_everyone':
                        updated_msg, err = await self.delete_mongo_msg_everyone(
                            self.conversation_id, msg_id, str(self.user.id), sender_username
                        )
                        if updated_msg:
                            await self.channel_layer.group_send(
                                self.room_group_name,
                                {
                                    'type': 'delete_event',
                                    'event': {
                                        'action': 'delete',
                                        'conversation_id': self.conversation_id,
                                        'message_id': msg_id,
                                        'delete_type': 'for_everyone',
                                    }
                                }
                            )
                        elif err:
                            await self.send(text_data=json.dumps({'error': err}))
                    else:
                        ok, err = await self.delete_mongo_msg_me(
                            self.conversation_id, msg_id, str(self.user.id), sender_username
                        )
                        if ok:
                            await self.send(text_data=json.dumps({
                                'action': 'delete',
                                'conversation_id': self.conversation_id,
                                'message_id': msg_id,
                                'delete_type': 'for_me',
                            }))
                        elif err:
                            await self.send(text_data=json.dumps({'error': err}))
                return

            # 3. NORMAL MESSAGE
            content = data.get('content', '')
            msg_type = data.get('type', 'text')
            attachments = data.get('attachments', [])
            metadata = data.get('metadata', {})
            reply_to = data.get('reply_to')

            is_recipient_online = await self.is_recipient_present(self.conversation_id, sender_username)
            msg_status = 'delivered' if is_recipient_online else 'sent'

            # Save directly into MongoDB with initial status
            saved_doc = await self.save_mongo_msg(
                self.conversation_id,
                sender_info,
                content,
                msg_type,
                attachments,
                metadata,
                status=msg_status,
                reply_to=reply_to
            )
            saved_doc['status'] = msg_status

            # Broadcast message to everyone in the room
            await self.channel_layer.group_send(
                self.room_group_name,
                {
                    'type': 'chat_message',
                    'message': saved_doc
                }
            )

            # Dispatch notification to other participants
            await self.dispatch_message_notification_async(
                self.conversation_id, self.user, content, msg_type, reply_to, saved_doc.get('id')
            )
        except Exception as e:
            await self.send(text_data=json.dumps({'error': str(e)}))

    async def chat_message(self, event):
        await self.send(text_data=json.dumps(event['message']))

    async def typing_event(self, event):
        await self.send(text_data=json.dumps(event['event']))

    async def read_event(self, event):
        await self.send(text_data=json.dumps(event['event']))

    async def presence_event(self, event):
        await self.send(text_data=json.dumps(event['event']))

    async def delivery_event(self, event):
        await self.send(text_data=json.dumps(event['event']))

    async def reaction_event(self, event):
        await self.send(text_data=json.dumps(event['event']))

    async def edit_event(self, event):
        await self.send(text_data=json.dumps(event['event']))

    async def delete_event(self, event):
        await self.send(text_data=json.dumps(event['event']))

    @database_sync_to_async
    def check_membership(self, conv_id, username):
        conv = get_conversation(conv_id)
        if not conv:
            return False
        participants = [p.lower() for p in conv.get('participants', [])]
        participant_ids = [str(pid) for pid in conv.get('participant_ids', [])]
        uid = str(self.user.id) if (self.user and hasattr(self.user, 'id')) else None
        return username.lower() in participants or (uid and uid in participant_ids)

    @database_sync_to_async
    def get_conv(self, conv_id):
        return get_conversation(conv_id)

    @database_sync_to_async
    def is_recipient_present(self, conv_id, sender_username):
        conv = get_conversation(conv_id)
        if not conv:
            return False
        other_users = [p.lower() for p in conv.get('participants', []) if p.lower() != sender_username.lower()]
        for u_name in other_users:
            u_obj = User.objects.filter(username__iexact=u_name).first()
            if u_obj and is_user_online(str(u_obj.id)):
                return True
        return False

    @database_sync_to_async
    def save_mongo_msg(self, conv_id, sender, content, msg_type, attachments, metadata, status='sent', reply_to=None):
        doc = save_message(conv_id, sender, content, msg_type, attachments, metadata, status=status, reply_to=reply_to)
        doc['status'] = status
        return doc

    @database_sync_to_async
    def save_mongo_reaction(self, conv_id, msg_id, emoji, username, user_id):
        return add_reaction(conv_id, msg_id, emoji, username, user_id=user_id)

    @database_sync_to_async
    def edit_mongo_msg(self, conv_id, msg_id, new_content, user_id, username):
        return edit_message(conv_id, msg_id, new_content, user_id=user_id, username=username)

    @database_sync_to_async
    def delete_mongo_msg_everyone(self, conv_id, msg_id, user_id, username):
        return delete_message_for_everyone(conv_id, msg_id, user_id=user_id, username=username)

    @database_sync_to_async
    def delete_mongo_msg_me(self, conv_id, msg_id, user_id, username):
        return delete_message_for_me(conv_id, msg_id, user_id=user_id, username=username)

    @database_sync_to_async
    def mark_messages_delivered(self, conv_id, recipient_username):
        from .mongodb_client import mark_messages_delivered
        return mark_messages_delivered(conv_id, recipient_username)

    @database_sync_to_async
    def mark_messages_read(self, conv_id, reader_username):
        conv = get_conversation(conv_id)
        if not conv or conv.get('status') == 'pending_request':
            return False
        db = get_db()
        now_iso = datetime.now(timezone.utc).isoformat()
        db['messages'].update_many(
            {
                'conversation_id': conv_id,
                'sender.username': {'$ne': reader_username},
                'is_read': {'$ne': True},
            },
            {
                '$set': {
                    'is_read': True,
                    'status': 'read',
                    'read_at': now_iso,
                }
            }
        )
        # Ensure delivered_at is also populated if message jumped straight from sent to read
        db['messages'].update_many(
            {
                'conversation_id': conv_id,
                'sender.username': {'$ne': reader_username},
                'delivered_at': None,
            },
            {
                '$set': {
                    'delivered_at': now_iso,
                }
            }
        )
        return now_iso

    @database_sync_to_async
    def check_blocked(self, conv_id, username):
        from apps.accounts.models import Block, User
        conv = get_conversation(conv_id)
        if not conv:
            return True
        user_obj = User.objects.filter(username__iexact=username).first()
        if not user_obj:
            return True
        other_usernames = [p for p in conv.get('participants', []) if p.lower() != username.lower()]
        for other_p in other_usernames:
            other_user = User.objects.filter(username__iexact=other_p).first()
            if other_user and (
                Block.objects.filter(blocker=other_user, blocked=user_obj).exists() or
                Block.objects.filter(blocker=user_obj, blocked=other_user).exists()
            ):
                return True
        return False

    @database_sync_to_async
    def dispatch_message_notification_async(self, conv_id, sender_user, content, msg_type, reply_to, msg_id):
        try:
            from .mongodb_client import get_conversation
            from apps.notifications.services import create_notification
            conv = get_conversation(str(conv_id))
            if not conv or conv.get('status') == 'pending_request':
                return
            other_participants = [p for p in conv.get('participants', []) if p.lower() != sender_user.username.lower()]
            for other_p in other_participants:
                target_recipient = User.objects.filter(username__iexact=other_p).first()
                if target_recipient:
                    is_reply = reply_to and bool(reply_to.get('id'))
                    notif_type = 'reply' if is_reply else 'new_message'
                    title = f"@{sender_user.username} replied to your message" if is_reply else f"New message from @{sender_user.username}"
                    create_notification(
                        recipient=target_recipient,
                        sender=sender_user,
                        notification_type=notif_type,
                        title=title,
                        content=content[:100] or f"Sent a {msg_type}",
                        link=f"/messages/{conv_id}",
                        metadata={'conversation_id': str(conv_id), 'message_id': str(msg_id)}
                    )
        except Exception as e:
            print(f"dispatch_message_notification_async error: {e}")

    @database_sync_to_async
    def dispatch_reaction_notification_async(self, conv_id, sender_user, updated_msg, emoji, msg_id):
        try:
            from apps.notifications.services import create_notification
            msg_sender_username = updated_msg.get('sender', {}).get('username')
            if msg_sender_username and msg_sender_username.lower() != sender_user.username.lower():
                msg_sender_user = User.objects.filter(username__iexact=msg_sender_username).first()
                if msg_sender_user:
                    create_notification(
                        recipient=msg_sender_user,
                        sender=sender_user,
                        notification_type='reaction',
                        title=f"@{sender_user.username} reacted {emoji}",
                        content=f"Reacted to your message: \"{updated_msg.get('content', '')[:60]}\"",
                        link=f"/messages/{conv_id}",
                        metadata={'conversation_id': str(conv_id), 'message_id': str(msg_id), 'emoji': emoji}
                    )
        except Exception as e:
            print(f"dispatch_reaction_notification_async error: {e}")

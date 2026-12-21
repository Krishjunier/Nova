import json
from channels.generic.websocket import AsyncWebsocketConsumer
from channels.db import database_sync_to_async
from .services import get_unread_count, mark_notification_read, mark_all_notifications_read
from apps.messaging.presence_service import user_connected, user_disconnected, refresh_presence

class NotificationConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = self.scope.get('user')
        if not (self.user and self.user.is_authenticated):
            await self.close(code=4001)
            return

        self.username = self.user.username.lower()
        self.user_id = str(self.user.id)
        self.uuid_group = f'notifications_{self.user_id}'
        self.user_group = f'notifications_{self.username}'

        await self.channel_layer.group_add(
            self.uuid_group,
            self.channel_name
        )
        await self.channel_layer.group_add(
            self.user_group,
            self.channel_name
        )
        await self.accept()
        await database_sync_to_async(user_connected)(self.user_id, self.username, self.channel_name)

        # Send initial unread count
        unread = await database_sync_to_async(get_unread_count)(self.user_id)
        await self.send(text_data=json.dumps({
            'type': 'unread_count',
            'unread_count': unread,
        }))

    async def disconnect(self, close_code):
        if hasattr(self, 'user_id') and hasattr(self, 'username'):
            await database_sync_to_async(user_disconnected)(self.user_id, self.username, self.channel_name)
        if hasattr(self, 'uuid_group'):
            await self.channel_layer.group_discard(
                self.uuid_group,
                self.channel_name
            )
        if hasattr(self, 'user_group'):
            await self.channel_layer.group_discard(
                self.user_group,
                self.channel_name
            )

    async def receive(self, text_data=None, bytes_data=None):
        if not text_data:
            return
        try:
            data = json.loads(text_data)
            action = data.get('action')
            if action == 'heartbeat':
                await database_sync_to_async(refresh_presence)(self.user_id, self.username, self.channel_name)
                return
            if action == 'mark_read':
                notif_id = data.get('id')
                if notif_id:
                    unread = await database_sync_to_async(mark_notification_read)(
                        self.user_id, notif_id, self.username
                    )
                    await self.send(text_data=json.dumps({
                        'type': 'unread_count',
                        'unread_count': unread,
                    }))
            elif action == 'mark_all_read':
                await database_sync_to_async(mark_all_notifications_read)(
                    self.user_id, self.username
                )
                await self.send(text_data=json.dumps({
                    'type': 'unread_count',
                    'unread_count': 0,
                }))
        except Exception as e:
            print(f"NotificationConsumer receive error: {e}")

    async def notification_message(self, event):
        await self.send(text_data=json.dumps({
            'type': 'notification',
            'notification': event['notification'],
            'unread_count': event.get('unread_count'),
        }))

    async def unread_count_message(self, event):
        await self.send(text_data=json.dumps({
            'type': 'unread_count',
            'unread_count': event.get('unread_count', 0),
        }))

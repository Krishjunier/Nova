import json
import uuid
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer


class PulseArticleConsumer(AsyncWebsocketConsumer):
    """
    Real-time WebSocket consumer for NEXUS AI PULSE 2.0 article discussions.
    Broadcasts live comments, replies, likes, reposts, and deletions for a given article UUID.
    REST APIs remain the authoritative source of truth.
    """

    async def connect(self):
        self.article_id = (self.scope.get("url_route", {}).get("kwargs", {}).get("article_id") or "").strip()
        try:
            uuid.UUID(self.article_id)
        except ValueError:
            await self.close(code=4004)
            return

        exists = await self._article_exists(self.article_id)
        if not exists:
            await self.close(code=4004)
            return

        self.room_group_name = f"pulse_article_{self.article_id}"
        await self.channel_layer.group_add(self.room_group_name, self.channel_name)
        await self.accept()

    async def disconnect(self, close_code):
        if hasattr(self, "room_group_name"):
            await self.channel_layer.group_discard(self.room_group_name, self.channel_name)

    async def pulse_event(self, event):
        payload = event.get("payload") or {}
        await self.send(text_data=json.dumps(payload))

    @database_sync_to_async
    def _article_exists(self, article_id: str) -> bool:
        from apps.feed.models import GlobalNewsArticle
        return GlobalNewsArticle.objects.filter(id=article_id).exists()

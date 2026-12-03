import os
from django.core.asgi import get_asgi_application
from django.conf import settings
from channels.routing import ProtocolTypeRouter, URLRouter
from channels.auth import AuthMiddlewareStack
from channels.security.websocket import OriginValidator
from django.urls import re_path

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.dev')
django_asgi_app = get_asgi_application()

# Import websocket consumer lazily after django is initialized
from apps.feed.consumers import PulseArticleConsumer
from apps.messaging.consumers import DirectMessageConsumer
from apps.notifications.consumers import NotificationConsumer

websocket_urlpatterns = [
    re_path(r'^ws/dm/(?P<conversation_id>[^/]+)/$', DirectMessageConsumer.as_asgi()),
    re_path(r'^ws/notifications/$', NotificationConsumer.as_asgi()),
    re_path(r'^ws/pulse/article/(?P<article_id>[^/]+)/$', PulseArticleConsumer.as_asgi()),
]

_ws_allowed_origins = list(set(
    getattr(settings, 'CORS_ALLOWED_ORIGINS', []) +
    ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:8000', 'http://127.0.0.1:8000']
))

application = ProtocolTypeRouter({
    'http': django_asgi_app,
    'websocket': OriginValidator(
        AuthMiddlewareStack(
            URLRouter(websocket_urlpatterns)
        ),
        _ws_allowed_origins,
    ),
})

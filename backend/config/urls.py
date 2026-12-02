from django.contrib import admin
from django.urls import path, include, re_path
from django.conf import settings
from django.conf.urls.static import static
from rest_framework.response import Response
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from apps.interactions.views import BookmarkListView
from apps.media.views import ProtectedMediaServeView

@api_view(['GET'])
@permission_classes([AllowAny])
def health_check(request):
    return Response({
        'status': 'healthy',
        'service': 'nexus-backend',
        'version': '1.0.0',
    })

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/health/', health_check, name='health-check'),
    path('api/accounts/', include('apps.accounts.urls')),
    path('api/auth/', include('apps.accounts.urls')),
    path('api/posts/', include('apps.posts.urls')),
    path('api/interactions/', include('apps.interactions.urls')),
    path('api/bookmarks/', BookmarkListView.as_view(), name='bookmarks-root'),
    path('api/feed/', include('apps.feed.urls')),
    path('api/nexus/', include('apps.feed.nexus_urls')),
    path('api/notifications/', include('apps.notifications.urls')),
    path('api/messaging/', include('apps.messaging.urls')),
    path('api/search/', include('apps.search.urls')),
    path('api/media/', include('apps.media.urls')),
    path('api/moderation/', include('apps.moderation.urls')),
    path('api/communities/', include('apps.communities.urls')),
    path('api/lists/', include('apps.lists.urls')),
    re_path(r'^media/(?P<path>.*)$', ProtectedMediaServeView.as_view(), name='protected-media-serve'),
]

if settings.DEBUG:
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)

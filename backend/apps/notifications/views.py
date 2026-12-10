import json
import time
from django.http import StreamingHttpResponse
from rest_framework import permissions, views, status, renderers
from rest_framework.response import Response
from .models import Notification
from .services import (
    get_user_notifications,
    get_grouped_notifications,
    generate_activity_digest,
    get_unread_count,
    mark_notification_read,
    mark_all_notifications_read,
    mark_notification_delivered,
    get_notification_analytics,
    get_user_preferences,
    update_user_preferences,
    save_push_subscription,
    remove_push_subscription,
    get_push_subscriptions,
)

class NotificationListView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        if not request.user.is_authenticated:
            return Response([])

        filter_type = request.query_params.get('type')
        try:
            items = get_user_notifications(
                user_id=str(request.user.id),
                filter_type=filter_type,
                limit=int(request.query_params.get('limit', 50)),
                skip=int(request.query_params.get('skip', 0)),
            )
            # Remove MongoDB internal _id for clean JSON
            for item in items:
                if '_id' in item:
                    del item['_id']
            return Response(items)
        except Exception as e:
            # Fallback to Django ORM
            qs = Notification.objects.filter(recipient=request.user).select_related('sender', 'post')
            if filter_type == 'unread':
                qs = qs.filter(is_read=False)
            elif filter_type == 'messages':
                qs = qs.filter(notification_type__in=['new_message', 'message_request'])
            elif filter_type == 'mentions':
                qs = qs.filter(notification_type__in=['reply', 'quote', 'mention', 'reaction'])
            from .serializers import NotificationSerializer
            return Response(NotificationSerializer(qs[:50], many=True).data)


class NotificationUnreadCountView(views.APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        if not request.user.is_authenticated:
            return Response({'unread_count': 0})
        count = get_unread_count(str(request.user.id))
        return Response({'unread_count': count})


class NotificationMarkReadView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        unread_count = mark_notification_read(
            user_id=str(request.user.id),
            notification_id=str(pk),
            username=request.user.username
        )
        return Response({'success': True, 'id': str(pk), 'unread_count': unread_count})


class NotificationMarkAllReadView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        mark_all_notifications_read(
            user_id=str(request.user.id),
            username=request.user.username
        )
        return Response({'success': True, 'unread_count': 0, 'message': 'All notifications marked as read.'})


class NotificationPreferencesView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        prefs = get_user_preferences(str(request.user.id))
        return Response(prefs)

    def put(self, request):
        updated = update_user_preferences(str(request.user.id), request.data)
        return Response(updated)

    def patch(self, request):
        updated = update_user_preferences(str(request.user.id), request.data)
        return Response(updated)


def sse_event_stream(user):
    """Generates Server-Sent Events for new notifications."""
    count = 0
    while count < 30:
        unread_count = get_unread_count(str(user.id))
        payload = {
            'unread_count': unread_count,
            'timestamp': time.time(),
        }
        yield f"data: {json.dumps(payload)}\n\n"
        time.sleep(2)
        count += 1


class EventStreamRenderer(renderers.BaseRenderer):
    media_type = 'text/event-stream'
    format = 'event-stream'

    def render(self, data, accepted_media_type=None, renderer_context=None):
        return data


class NotificationSSEView(views.APIView):
    permission_classes = [permissions.AllowAny]
    renderer_classes = [EventStreamRenderer]

    def get(self, request):
        if not request.user.is_authenticated:
            def guest_stream():
                yield f"data: {json.dumps({'unread_count': 0})}\n\n"
            response = StreamingHttpResponse(
                guest_stream(),
                content_type='text/event-stream'
            )
            response['Cache-Control'] = 'no-cache'
            response['X-Accel-Buffering'] = 'no'
            return response

        response = StreamingHttpResponse(
            sse_event_stream(request.user),
            content_type='text/event-stream'
        )
        response['Cache-Control'] = 'no-cache'
        response['X-Accel-Buffering'] = 'no'
        return response


class NotificationGroupedListView(views.APIView):
    """Returns grouped notifications (e.g. 'Alice and 2 others liked your post')."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        limit = int(request.query_params.get('limit', 30))
        items = get_grouped_notifications(str(request.user.id), limit=limit)
        for item in items:
            item.pop('_id', None)
        return Response(items)


class NotificationDigestView(views.APIView):
    """Generates daily or weekly activity digest for the authenticated user."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        period = request.query_params.get('period', 'daily')
        if period not in ('daily', 'weekly'):
            period = 'daily'
        digest = generate_activity_digest(str(request.user.id), period=period)
        return Response(digest)


class NotificationMarkDeliveredView(views.APIView):
    """Marks a notification as delivered to client device/tab."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        ok = mark_notification_delivered(str(request.user.id), str(pk))
        return Response({'success': ok, 'id': str(pk), 'delivery_status': 'delivered'})


class NotificationAnalyticsView(views.APIView):
    """Returns notification delivery, quiet-hour deferral, and open/read rate analytics."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        analytics = get_notification_analytics(str(request.user.id))
        return Response(analytics)


class PushSubscribeView(views.APIView):
    """Manages Web Push API subscriptions (endpoint + p256dh/auth keys)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        subs = get_push_subscriptions(str(request.user.id))
        return Response({'count': len(subs), 'subscriptions': subs})

    def post(self, request):
        endpoint = request.data.get('endpoint')
        if not endpoint:
            return Response({'error': 'Push subscription endpoint is required.'}, status=status.HTTP_400_BAD_REQUEST)
        res = save_push_subscription(str(request.user.id), request.data)
        return Response(res, status=status.HTTP_201_CREATED)

    def delete(self, request):
        endpoint = request.data.get('endpoint', '')
        removed = remove_push_subscription(str(request.user.id), endpoint)
        return Response({'unsubscribed': removed})

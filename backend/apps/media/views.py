import os
import mimetypes
from django.conf import settings
from django.http import FileResponse, Http404, HttpResponse, HttpResponseForbidden
from django.utils._os import safe_join
from rest_framework import views, status, permissions, generics, exceptions
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser
from .models import Media
from .serializers import MediaSerializer
from .validators import validate_media_file
from apps.posts.privacy import filter_visible_posts, get_viewer_relationships


def can_access_media(user, media: Media) -> bool:
    """
    Object-level authorization for Media metadata, download, and streaming.
    Rules:
    1. Deleted media is inaccessible.
    2. Owner (uploader) or staff can always access non-deleted media.
    3. Blocked users (in either direction) are denied.
    4. Conversation attachments require active conversation membership.
    5. Post attachments inherit centralized post visibility (filter_visible_posts).
    6. Unattached media is private to the owner (default deny).
    """
    if not media or media.is_deleted:
        return False

    is_auth = bool(user and user.is_authenticated)

    # 2. Owner or staff access
    if is_auth and (user.is_staff or media.uploader_id == user.id):
        return True

    # 3. Block check
    if is_auth:
        _, blocked_ids = get_viewer_relationships(user)
        if media.uploader_id in blocked_ids:
            return False

    # 4. Direct conversation_id check
    if media.conversation_id:
        if not is_auth:
            return False
        from apps.messaging.mongodb_client import get_conversation
        conv = get_conversation(str(media.conversation_id))
        if not conv:
            return False
        participants = [p.lower() for p in conv.get('participants', [])]
        participant_ids = [str(pid) for pid in conv.get('participant_ids', [])]
        return (user.username.lower() in participants) or (str(user.id) in participant_ids)

    # 5. Post attachment visibility check
    attached_posts = media.posts.all()
    if attached_posts.exists():
        return filter_visible_posts(attached_posts, user if is_auth else None).exists()

    # 6. Fallback check: is media attached to any MongoDB DM message?
    try:
        from apps.messaging.mongodb_client import get_db, get_conversation
        db = get_db()
        msg_doc = db['messages'].find_one(
            {'attachments.id': str(media.id), 'is_deleted': {'$ne': True}},
            {'conversation_id': 1}
        )
        if msg_doc and msg_doc.get('conversation_id'):
            if not is_auth:
                return False
            conv = get_conversation(str(msg_doc['conversation_id']))
            if not conv:
                return False
            participants = [p.lower() for p in conv.get('participants', [])]
            participant_ids = [str(pid) for pid in conv.get('participant_ids', [])]
            return (user.username.lower() in participants) or (str(user.id) in participant_ids)
    except Exception:
        pass

    # 7. Default deny for unattached private media
    return False


def _serve_bytes_response(request, data: bytes, content_type: str, filename: str, as_attachment: bool = False, is_public_profile_asset: bool = False):
    file_size = len(data)
    range_header = request.headers.get('Range') or request.META.get('HTTP_RANGE')
    if range_header and range_header.startswith('bytes='):
        try:
            range_spec = range_header.replace('bytes=', '').split(',')[0].strip()
            start_str, end_str = range_spec.split('-')
            start = int(start_str) if start_str else 0
            end = int(end_str) if end_str else file_size - 1
            end = min(end, file_size - 1)
            if start > end or start >= file_size:
                return HttpResponse(status=416)

            length = end - start + 1
            resp = HttpResponse(data[start:end + 1], status=206, content_type=content_type)
            resp['Content-Range'] = f'bytes {start}-{end}/{file_size}'
            resp['Content-Length'] = str(length)
            resp['Accept-Ranges'] = 'bytes'
            return resp
        except Exception:
            pass

    resp = HttpResponse(data, content_type=content_type)
    resp['Content-Length'] = str(file_size)
    resp['Accept-Ranges'] = 'bytes'
    if is_public_profile_asset:
        resp['Cache-Control'] = 'public, max-age=3600'
    if as_attachment:
        resp['Content-Disposition'] = f'attachment; filename="{filename}"'
    return resp


def _serve_media_file_response(request, file_path: str, as_attachment: bool = False):
    """Serves a file from MEDIA_ROOT or persistent StoredMediaFile with HTTP Range support."""
    clean_rel = file_path.replace('\\', '/').lstrip('/')
    is_public_profile_asset = clean_rel.startswith('avatars/') or clean_rel.startswith('banners/')

    try:
        full_path = safe_join(settings.MEDIA_ROOT, clean_rel)
    except Exception:
        raise Http404("Invalid media path.")

    if os.path.exists(full_path) and os.path.isfile(full_path):
        content_type, _ = mimetypes.guess_type(full_path)
        content_type = content_type or 'application/octet-stream'
        file_size = os.path.getsize(full_path)

        range_header = request.headers.get('Range') or request.META.get('HTTP_RANGE')
        if range_header and range_header.startswith('bytes='):
            try:
                range_spec = range_header.replace('bytes=', '').split(',')[0].strip()
                start_str, end_str = range_spec.split('-')
                start = int(start_str) if start_str else 0
                end = int(end_str) if end_str else file_size - 1
                end = min(end, file_size - 1)
                if start > end or start >= file_size:
                    return HttpResponse(status=416)

                length = end - start + 1
                with open(full_path, 'rb') as f:
                    f.seek(start)
                    data = f.read(length)

                resp = HttpResponse(data, status=206, content_type=content_type)
                resp['Content-Range'] = f'bytes {start}-{end}/{file_size}'
                resp['Content-Length'] = str(length)
                resp['Accept-Ranges'] = 'bytes'
                return resp
            except Exception:
                pass

        response = FileResponse(open(full_path, 'rb'), content_type=content_type)
        response['Content-Length'] = str(file_size)
        response['Accept-Ranges'] = 'bytes'
        if is_public_profile_asset:
            response['Cache-Control'] = 'public, max-age=3600'
        if as_attachment:
            filename = os.path.basename(full_path)
            response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response

    from .models import StoredMediaFile
    stored = StoredMediaFile.objects.filter(path=clean_rel).first()
    if stored is None:
        raise Http404("Media file not found.")

    content_type = stored.content_type or mimetypes.guess_type(clean_rel)[0] or 'application/octet-stream'
    filename = os.path.basename(clean_rel)
    return _serve_bytes_response(
        request,
        bytes(stored.content),
        content_type=content_type,
        filename=filename,
        as_attachment=as_attachment,
        is_public_profile_asset=is_public_profile_asset,
    )


class MediaUploadView(views.APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        file_obj = request.FILES.get('file')
        if not file_obj:
            return Response({'error': 'No file was provided.'}, status=status.HTTP_400_BAD_REQUEST)

        conversation_id = request.data.get('conversation_id')
        if conversation_id:
            from apps.messaging.mongodb_client import get_conversation
            conv = get_conversation(str(conversation_id))
            if not conv:
                return Response({'error': 'Conversation not found.'}, status=status.HTTP_404_NOT_FOUND)
            participants = [p.lower() for p in conv.get('participants', [])]
            participant_ids = [str(pid) for pid in conv.get('participant_ids', [])]
            if request.user.username.lower() not in participants and str(request.user.id) not in participant_ids:
                return Response(
                    {'error': 'You do not have permission to upload media to this conversation.'},
                    status=status.HTTP_403_FORBIDDEN
                )

        media_type = validate_media_file(file_obj)
        media = Media.objects.create(
            uploader=request.user,
            file=file_obj,
            media_type=media_type,
            file_size=file_obj.size,
            conversation_id=str(conversation_id) if conversation_id else None,
        )
        return Response(MediaSerializer(media, context={'request': request}).data, status=status.HTTP_201_CREATED)


class MediaDetailView(generics.RetrieveDestroyAPIView):
    queryset = Media.objects.filter(is_deleted=False)
    serializer_class = MediaSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        if not can_access_media(request.user, instance):
            raise exceptions.PermissionDenied("You do not have permission to access this media.")
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    def perform_destroy(self, instance):
        if instance.uploader != self.request.user and not self.request.user.is_staff:
            raise exceptions.PermissionDenied("You do not have permission to delete this media.")
        instance.is_deleted = True
        instance.save(update_fields=['is_deleted'])


class MediaDownloadView(views.APIView):
    """
    Authorized media download & streaming endpoint (/api/media/<uuid:pk>/download/).
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, pk):
        media = Media.objects.filter(id=pk, is_deleted=False).first()
        if not media:
            raise Http404("Media not found.")
        if not can_access_media(request.user, media):
            return HttpResponseForbidden("You do not have permission to access this media.")
        if not media.file:
            raise Http404("Media file not found.")

        as_attachment = request.query_params.get('download', '').lower() in ('1', 'true')
        return _serve_media_file_response(request, media.file.name, as_attachment=as_attachment)


class ProtectedMediaServeView(views.APIView):
    """
    Replaces unauthenticated static media serving at /media/<path>.
    Enforces object-level authorization for all Media records while allowing public avatars/banners.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, path):
        clean_path = path.lstrip('/')
        media = Media.objects.filter(file=clean_path).first()
        if media:
            if media.is_deleted:
                raise Http404("Media not found.")
            if not can_access_media(request.user, media):
                return HttpResponseForbidden("You do not have permission to access this media.")

        # Avatars and banners are public profile assets; all other files under uploads/ require a valid authorized Media record
        if clean_path.startswith('uploads/') and not media:
            return HttpResponseForbidden("You do not have permission to access this file.")

        return _serve_media_file_response(request, clean_path, as_attachment=False)

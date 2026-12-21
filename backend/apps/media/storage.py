import mimetypes
import os
from urllib.parse import urljoin
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import Storage
from django.utils.deconstruct import deconstructible


@deconstructible
class DatabaseMediaStorage(Storage):
    """
    Django Storage backend that persists uploaded files in PostgreSQL
    (`StoredMediaFile`) so avatars, banners, and attachments survive
    ephemeral container restarts/redeploys (e.g. Render free/standard dynos).
    """

    def _normalize_name(self, name: str) -> str:
        return name.replace('\\', '/').lstrip('/')

    def _open(self, name, mode='rb'):
        from .models import StoredMediaFile
        clean = self._normalize_name(name)
        record = StoredMediaFile.objects.filter(path=clean).first()
        if record is not None:
            return ContentFile(bytes(record.content), name=clean)
        # Fallback to local disk if present (e.g. seeded local files)
        local_path = os.path.join(str(settings.MEDIA_ROOT), clean)
        if os.path.isfile(local_path):
            with open(local_path, 'rb') as f:
                return ContentFile(f.read(), name=clean)
        raise FileNotFoundError(f"Media file '{clean}' does not exist.")

    def _save(self, name, content):
        from .models import StoredMediaFile
        clean = self._normalize_name(name)
        if hasattr(content, 'seek'):
            content.seek(0)
        data = content.read()
        if isinstance(data, str):
            data = data.encode('utf-8')
        guessed_type, _ = mimetypes.guess_type(clean)
        content_type = getattr(content, 'content_type', None) or guessed_type or 'application/octet-stream'

        StoredMediaFile.objects.update_or_create(
            path=clean,
            defaults={
                'content': data,
                'content_type': content_type[:120],
                'size': len(data),
            },
        )
        return clean

    def exists(self, name):
        from .models import StoredMediaFile
        clean = self._normalize_name(name)
        if StoredMediaFile.objects.filter(path=clean).exists():
            return True
        local_path = os.path.join(str(settings.MEDIA_ROOT), clean)
        return os.path.isfile(local_path)

    def delete(self, name):
        from .models import StoredMediaFile
        clean = self._normalize_name(name)
        StoredMediaFile.objects.filter(path=clean).delete()

    def size(self, name):
        from .models import StoredMediaFile
        clean = self._normalize_name(name)
        size_val = StoredMediaFile.objects.filter(path=clean).values_list('size', flat=True).first()
        if size_val is not None:
            return size_val
        local_path = os.path.join(str(settings.MEDIA_ROOT), clean)
        if os.path.isfile(local_path):
            return os.path.getsize(local_path)
        return 0

    def url(self, name):
        clean = self._normalize_name(name)
        base = getattr(settings, 'MEDIA_URL', '/media/') or '/media/'
        if not base.endswith('/'):
            base += '/'
        return urljoin(base, clean)

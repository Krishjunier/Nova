from rest_framework.exceptions import ValidationError

MAX_IMAGE_SIZE = 10 * 1024 * 1024  # 10MB
MAX_VIDEO_SIZE = 50 * 1024 * 1024  # 50MB
MAX_AUDIO_SIZE = 25 * 1024 * 1024  # 25MB
MAX_DOCUMENT_SIZE = 50 * 1024 * 1024  # 50MB

ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg']
ALLOWED_AUDIO_TYPES = [
    'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/wave', 'audio/x-wav',
    'audio/ogg', 'audio/aac', 'audio/m4a', 'audio/x-m4a', 'audio/webm'
]
ALLOWED_DOCUMENT_TYPES = [
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain', 'text/csv', 'application/json',
    'application/zip', 'application/x-zip-compressed'
]

def validate_media_file(file_obj):
    content_type = getattr(file_obj, 'content_type', '')
    size = getattr(file_obj, 'size', 0)
    filename = getattr(file_obj, 'name', '').lower()

    if content_type in ALLOWED_IMAGE_TYPES or filename.endswith(('.jpg', '.jpeg', '.png', '.webp', '.gif')):
        if size > MAX_IMAGE_SIZE:
            raise ValidationError(f"Image exceeds max size of 10MB. Current: {size // (1024*1024)}MB")
        return 'image' if not filename.endswith('.gif') and content_type != 'image/gif' else 'gif'
    elif content_type in ALLOWED_VIDEO_TYPES or filename.endswith(('.mp4', '.webm', '.mov', '.ogg', '.m4v')):
        if size > MAX_VIDEO_SIZE:
            raise ValidationError(f"Video exceeds max size of 50MB. Current: {size // (1024*1024)}MB")
        return 'video'
    elif content_type in ALLOWED_AUDIO_TYPES or filename.endswith(('.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac')):
        if size > MAX_AUDIO_SIZE:
            raise ValidationError(f"Audio exceeds max size of 25MB. Current: {size // (1024*1024)}MB")
        return 'audio'
    elif content_type in ALLOWED_DOCUMENT_TYPES or filename.endswith(('.pdf', '.doc', '.docx', '.txt', '.csv', '.json', '.zip')):
        if size > MAX_DOCUMENT_SIZE:
            raise ValidationError(f"Document exceeds max size of 50MB. Current: {size // (1024*1024)}MB")
        return 'document'
    else:
        # Default fallback to document for any device files
        return 'document'

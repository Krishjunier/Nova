from .base import *
import os

DEBUG = True
ALLOWED_HOSTS = ['*']
EMAIL_BACKEND = 'django.core.mail.backends.console.EmailBackend'

# Use SQLite by default in dev unless USE_POSTGRES=true
if os.getenv('USE_POSTGRES', 'False').lower() not in ('true', '1'):
    DATABASES['default'] = {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': BASE_DIR / 'db.sqlite3',
        'OPTIONS': {'timeout': 30},
    }

# Use InMemoryChannelLayer in dev unless USE_REDIS=true
if os.getenv('USE_REDIS', 'False').lower() not in ('true', '1'):
    CHANNEL_LAYERS = {
        'default': {
            'BACKEND': 'channels.layers.InMemoryChannelLayer',
        },
    }

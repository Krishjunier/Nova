import os
from pathlib import Path
from datetime import timedelta
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent
load_dotenv(BASE_DIR / '.env')

SECRET_KEY = os.getenv('DJANGO_SECRET_KEY', 'django-insecure-nexus-dev-secret-key-replace-in-prod')
DEBUG = os.getenv('DJANGO_DEBUG', 'True').lower() in ('true', '1', 'yes')

ALLOWED_HOSTS = [
    h.strip()
    for h in os.getenv('DJANGO_ALLOWED_HOSTS', 'localhost,127.0.0.1,0.0.0.0,backend,.onrender.com').split(',')
    if h.strip()
]

AUTH_USER_MODEL = 'accounts.User'

DJANGO_APPS = [
    'daphne',
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
]

THIRD_PARTY_APPS = [
    'rest_framework',
    'corsheaders',
    'channels',
    'django_filters',
    'django_celery_beat',
]

LOCAL_APPS = [
    'apps.accounts.apps.AccountsConfig',
    'apps.media.apps.MediaConfig',
    'apps.posts.apps.PostsConfig',
    'apps.interactions.apps.InteractionsConfig',
    'apps.feed.apps.FeedConfig',
    'apps.notifications.apps.NotificationsConfig',
    'apps.messaging.apps.MessagingConfig',
    'apps.search.apps.SearchConfig',
    'apps.moderation.apps.ModerationConfig',
    'apps.communities.apps.CommunitiesConfig',
    'apps.lists.apps.ListsConfig',
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [BASE_DIR / 'templates'],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'
ASGI_APPLICATION = 'config.asgi.application'

DATABASE_URL = os.getenv('DATABASE_URL')

if os.getenv('USE_SQLITE', 'False').lower() in ('true', '1'):
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'db.sqlite3',
        }
    }
elif DATABASE_URL:
    import dj_database_url
    DATABASES = {
        'default': dj_database_url.parse(
            DATABASE_URL,
            conn_max_age=600,
            ssl_require=True,
        )
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.postgresql',
            'NAME': os.getenv('POSTGRES_DB', 'nexus'),
            'USER': os.getenv('POSTGRES_USER', 'nexus'),
            'PASSWORD': os.getenv('POSTGRES_PASSWORD', 'nexus_secret'),
            'HOST': os.getenv('POSTGRES_HOST', 'localhost'),
            'PORT': os.getenv('POSTGRES_PORT', '5432'),
        }
    }

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator', 'OPTIONS': {'min_length': 8}},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
STATICFILES_DIRS = []

MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media_files'

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# REST Framework settings
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'rest_framework.authentication.SessionAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticatedOrReadOnly',
    ],
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 20,
    'DEFAULT_FILTER_BACKENDS': [
        'django_filters.rest_framework.DjangoFilterBackend',
        'rest_framework.filters.SearchFilter',
        'rest_framework.filters.OrderingFilter',
    ],
}

# Redis & Channels
REDIS_URL = os.getenv('REDIS_URL', 'redis://localhost:6379/0')

CHANNEL_LAYERS = {
    'default': {
        'BACKEND': 'channels_redis.core.RedisChannelLayer',
        'CONFIG': {
            'hosts': [REDIS_URL],
        },
    },
}

# Celery Settings (use Redis when configured/available, or filesystem transport for local dev without Redis)
import socket as _socket

def _redis_available(host='127.0.0.1', port=6379):
    try:
        with _socket.create_connection((host, port), timeout=0.3):
            return True
    except OSError:
        return False

_env_broker = os.getenv('CELERY_BROKER_URL', '').strip()
if _env_broker:
    CELERY_BROKER_URL = _env_broker
    CELERY_RESULT_BACKEND = os.getenv('CELERY_RESULT_BACKEND', 'redis://localhost:6379/2')
elif _redis_available():
    CELERY_BROKER_URL = 'redis://localhost:6379/1'
    CELERY_RESULT_BACKEND = os.getenv('CELERY_RESULT_BACKEND', 'redis://localhost:6379/2')
else:
    _celery_dir = BASE_DIR / '.celery_broker'
    (_celery_dir / 'in').mkdir(parents=True, exist_ok=True)
    (_celery_dir / 'processed').mkdir(parents=True, exist_ok=True)
    CELERY_BROKER_URL = 'filesystem://'
    CELERY_BROKER_TRANSPORT_OPTIONS = {
        'data_folder_in': str(_celery_dir / 'in'),
        'data_folder_out': str(_celery_dir / 'in'),
        'data_folder_processed': str(_celery_dir / 'processed'),
    }
    CELERY_RESULT_BACKEND = 'cache+memory://'

CELERY_ACCEPT_CONTENT = ['json']
CELERY_TASK_SERIALIZER = 'json'
CELERY_RESULT_SERIALIZER = 'json'
CELERY_TIMEZONE = TIME_ZONE

# Separated Celery queues so slow translation never blocks breaking-news ingestion
CELERY_TASK_ROUTES = {
    'apps.feed.tasks.ingest_breaking_news': {'queue': 'breaking'},
    'apps.feed.tasks.ingest_global_news': {'queue': 'ingest'},
    'apps.feed.tasks.recluster_and_classify': {'queue': 'ingest'},
    'apps.feed.tasks.refresh_trending_news': {'queue': 'ingest'},
    'apps.feed.tasks.refresh_category_country_feeds': {'queue': 'ingest'},
    'apps.feed.tasks.ingest_sports_intelligence': {'queue': 'ingest'},
    'apps.feed.tasks.ingest_weather_intelligence': {'queue': 'ingest'},
    'apps.feed.tasks.ingest_video_intelligence': {'queue': 'ingest'},
    'apps.feed.tasks.backfill_translations': {'queue': 'translation'},
    'apps.feed.tasks.generate_scheduled_briefing': {'queue': 'briefing'},
    'apps.feed.tasks.translate_articles': {'queue': 'translation'},
}

from celery.schedules import crontab

# NEXUS AI PULSE — Continuous Ingestion & Scheduled Global Briefings (IST -> UTC)
CELERY_BEAT_SCHEDULE = {
    'pulse-breaking-news-5m': {
        'task': 'apps.feed.tasks.ingest_breaking_news',
        'schedule': 300.0,
    },
    'pulse-global-news-10m': {
        'task': 'apps.feed.tasks.ingest_global_news',
        'schedule': 600.0,
    },
    'pulse-recluster-15m': {
        'task': 'apps.feed.tasks.recluster_and_classify',
        'schedule': 900.0,
    },
    'pulse-trending-30m': {
        'task': 'apps.feed.tasks.refresh_trending_news',
        'schedule': 1800.0,
    },
    'pulse-cache-refresh-1h': {
        'task': 'apps.feed.tasks.refresh_category_country_feeds',
        'schedule': 3600.0,
    },
    'pulse-sports-live-2m': {
        'task': 'apps.feed.tasks.ingest_sports_intelligence',
        'schedule': 120.0,
    },
    'pulse-weather-30m': {
        'task': 'apps.feed.tasks.ingest_weather_intelligence',
        'schedule': 1800.0,
    },
    'pulse-videos-15m': {
        'task': 'apps.feed.tasks.ingest_video_intelligence',
        'schedule': 900.0,
    },
    'pulse-translation-backfill-5m': {
        'task': 'apps.feed.tasks.backfill_translations',
        'schedule': 300.0,
    },
    # 6:00 AM IST = 00:30 UTC
    'pulse-briefing-morning-ist': {
        'task': 'apps.feed.tasks.generate_scheduled_briefing',
        'schedule': crontab(hour=0, minute=30),
        'args': ('morning',),
    },
    # 12:00 PM IST = 06:30 UTC
    'pulse-briefing-midday-ist': {
        'task': 'apps.feed.tasks.generate_scheduled_briefing',
        'schedule': crontab(hour=6, minute=30),
        'args': ('midday',),
    },
    # 6:00 PM IST = 12:30 UTC
    'pulse-briefing-evening-ist': {
        'task': 'apps.feed.tasks.generate_scheduled_briefing',
        'schedule': crontab(hour=12, minute=30),
        'args': ('evening',),
    },
    # 10:00 PM IST = 16:30 UTC
    'pulse-briefing-recap-ist': {
        'task': 'apps.feed.tasks.generate_scheduled_briefing',
        'schedule': crontab(hour=16, minute=30),
        'args': ('recap',),
    },
}

# CORS & CSRF
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        'CORS_ALLOWED_ORIGINS',
        'https://nova-omega-sepia.vercel.app,http://localhost:3000,http://127.0.0.1:3000'
    ).split(',') if origin.strip()
]
CORS_ALLOW_ALL_ORIGINS = DEBUG

CSRF_TRUSTED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        'CSRF_TRUSTED_ORIGINS',
        os.getenv(
            'CORS_ALLOWED_ORIGINS',
            'https://nova-omega-sepia.vercel.app,http://localhost:3000,http://127.0.0.1:3000'
        )
    ).split(',') if origin.strip()
]

CSRF_COOKIE_HTTPONLY = False
CSRF_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_HTTPONLY = True

SESSION_COOKIE_AGE = 60 * 60 * 24 * 14  # 14 days
SESSION_EXPIRE_AT_BROWSER_CLOSE = False

# Gemini AI Bot Configuration
GEMINI_API_KEY = os.getenv('GEMINI_API_KEY', '')
GEMINI_MODEL = os.getenv('GEMINI_MODEL', 'gemini-3.5-flash')
GEMINI_PROJECT_ID = os.getenv('GEMINI_PROJECT_ID', 'projects/880943874240')
GEMINI_PROJECT_NUMBER = os.getenv('GEMINI_PROJECT_NUMBER', '880943874240')

"""
Celery Beat background tasks for NEXUS AI PULSE scheduled global publishing:
- Duplicate-job prevention via cache lock
- Exponential-backoff retries (max_retries=3)
- Execution timestamps, duration, and failure monitoring
"""

import logging
import time
from datetime import datetime, timezone
from celery import shared_task
from django.core.cache import cache

from .news_service import (
    backfill_missing_images,
    backfill_missing_summaries,
    backfill_translations_for_languages,
    generate_and_store_scheduled_briefing,
    get_global_news_overview,
    ingest_global_news,
    ingest_sports_intelligence,
    ingest_video_intelligence,
    ingest_weather_intelligence,
    recluster_recent_stories,
    refresh_common_news_cache,
)

logger = logging.getLogger(__name__)
TASK_METRICS_KEY = "nexus_ai_pulse:task_metrics"


def get_task_metrics() -> dict:
    return cache.get(TASK_METRICS_KEY) or {}


def _run_with_lock(task_name: str, lock_seconds: int, fn):
    lock_key = f"nexus_ai_pulse:lock:{task_name}"
    if not cache.add(lock_key, "1", timeout=lock_seconds):
        logger.info("Skipping duplicate task execution for %s", task_name)
        return {"skipped": True, "reason": "already_running", "task": task_name}

    t0 = time.perf_counter()
    metrics = dict(cache.get(TASK_METRICS_KEY) or {})
    entry = dict(metrics.get(task_name) or {"run_count": 0, "failure_count": 0})
    try:
        result = fn()
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        entry.update({
            "last_run_at": datetime.now(timezone.utc).isoformat(),
            "last_status": "success",
            "last_duration_ms": elapsed_ms,
            "run_count": entry.get("run_count", 0) + 1,
            "last_error": "",
        })
        metrics[task_name] = entry
        cache.set(TASK_METRICS_KEY, metrics, timeout=None)
        return result
    except Exception as exc:
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        entry.update({
            "last_run_at": datetime.now(timezone.utc).isoformat(),
            "last_status": "failed",
            "last_duration_ms": elapsed_ms,
            "failure_count": entry.get("failure_count", 0) + 1,
            "last_error": str(exc)[:200],
        })
        metrics[task_name] = entry
        cache.set(TASK_METRICS_KEY, metrics, timeout=None)
        raise
    finally:
        cache.delete(lock_key)


@shared_task(
    name="apps.feed.tasks.ingest_breaking_news",
    acks_late=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=300,
    max_retries=3,
)
def task_ingest_breaking_news():
    return _run_with_lock("ingest_breaking_news", 240, ingest_global_news)


@shared_task(
    name="apps.feed.tasks.ingest_global_news",
    acks_late=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=300,
    max_retries=3,
)
def task_ingest_global_news():
    def _ingest_and_summarize():
        stats = ingest_global_news()
        if stats.get("ingested", 0) > 0:
            get_global_news_overview(force_refresh=True)
        return stats
    return _run_with_lock("ingest_global_news", 540, _ingest_and_summarize)


@shared_task(
    name="apps.feed.tasks.recluster_and_classify",
    acks_late=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=3,
)
def task_recluster_and_classify():
    return _run_with_lock("recluster_and_classify", 600, recluster_recent_stories)


@shared_task(
    name="apps.feed.tasks.refresh_trending_news",
    acks_late=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=3,
)
def task_refresh_trending_news():
    return _run_with_lock(
        "refresh_trending_news",
        1200,
        lambda: recluster_recent_stories(refresh_trending_only=True),
    )


@shared_task(
    name="apps.feed.tasks.backfill_missing_images",
    acks_late=True,
)
def task_backfill_missing_images(batch_size: int = 20):
    return _run_with_lock(
        "backfill_missing_images",
        600,
        lambda: backfill_missing_images(batch_size=batch_size),
    )


@shared_task(
    name="apps.feed.tasks.backfill_missing_summaries",
    acks_late=True,
)
def task_backfill_missing_summaries(batch_size: int = 30):
    return _run_with_lock(
        "backfill_missing_summaries",
        600,
        lambda: backfill_missing_summaries(batch_size=batch_size),
    )


@shared_task(
    name="apps.feed.tasks.refresh_category_country_feeds",
    acks_late=True,
)
def task_refresh_category_country_feeds():
    def _do():
        refresh_common_news_cache()
        return {"cache_refreshed": True}
    return _run_with_lock("refresh_category_country_feeds", 1800, _do)


@shared_task(
    name="apps.feed.tasks.generate_scheduled_briefing",
    acks_late=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=3,
)
def task_generate_scheduled_briefing(edition: str = "morning"):
    def _do():
        briefing = generate_and_store_scheduled_briefing(edition=edition)
        return {"edition": edition, "briefing_id": str(briefing.id)}
    return _run_with_lock(f"generate_scheduled_briefing:{edition}", 1800, _do)


@shared_task(
    name="apps.feed.tasks.translate_articles",
    acks_late=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=2,
)
def task_translate_articles(article_ids: list[str], target_lang: str):
    from .models import GlobalNewsArticle
    from .news_service import get_or_create_translations

    articles = list(GlobalNewsArticle.objects.filter(id__in=article_ids))
    if not articles:
        return {"translated": 0}
    translated = 0
    for art in articles:
        tr_map = get_or_create_translations([art], target_lang, allow_remote=True, max_remote_batch=1)
        tr = tr_map.get(str(art.id))
        if tr and tr.translation_status == "completed":
            translated += 1
    return {"translated": translated, "language": target_lang}


@shared_task(
    name="apps.feed.tasks.ingest_sports_intelligence",
    acks_late=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=2,
)
def task_ingest_sports_intelligence():
    return _run_with_lock("ingest_sports_intelligence", 110, ingest_sports_intelligence)


@shared_task(
    name="apps.feed.tasks.ingest_weather_intelligence",
    acks_late=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=2,
)
def task_ingest_weather_intelligence():
    return _run_with_lock("ingest_weather_intelligence", 900, ingest_weather_intelligence)


@shared_task(
    name="apps.feed.tasks.ingest_video_intelligence",
    acks_late=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=2,
)
def task_ingest_video_intelligence():
    return _run_with_lock("ingest_video_intelligence", 600, ingest_video_intelligence)


@shared_task(
    name="apps.feed.tasks.backfill_translations",
    acks_late=True,
)
def task_backfill_translations(batch_size: int = 24):
    return _run_with_lock(
        "backfill_translations",
        900,
        lambda: backfill_translations_for_languages(batch_size=batch_size),
    )

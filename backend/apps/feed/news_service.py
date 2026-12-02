"""
NEXUS AI PULSE — Global News Intelligence Pipeline & Cursor-Paginated Feed Service.

One Global News Database -> One Common News Feed -> All NOVA Users.
User-specific bookmarks/saved stories are stored separately in SavedNewsArticle.
"""

import base64
import hashlib
import json
import logging
import os
import re
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
import requests
from django.core.cache import cache
from django.db.models import Q
from django.utils.dateparse import parse_datetime

from zoneinfo import ZoneInfo

from .models import GlobalNewsArticle, NewsTranslation, SavedNewsArticle, ScheduledBriefing
from .news_metadata import (
    CATEGORIES,
    COUNTRIES,
    COUNTRY_BY_CODE,
    EDITORIAL_LABELS,
    LANGUAGE_BY_CODE,
    LANGUAGES,
    REGIONS,
    classify_category,
    classify_editorial_labels,
    detect_country_and_region,
)
from .news_providers import (
    collect_all_providers,
    credential_manager,
    sanitize_text,
    validate_external_url,
)

logger = logging.getLogger(__name__)

COMMON_FEED_CACHE_TTL = 60
NEWS_CACHE_VERSION_KEY = "nexus_ai_pulse:feed_version"


def _get_cache_version() -> int:
    ver = cache.get(NEWS_CACHE_VERSION_KEY)
    if ver is None:
        cache.set(NEWS_CACHE_VERSION_KEY, 1, timeout=None)
        return 1
    return int(ver)


def _bump_cache_version():
    try:
        cache.incr(NEWS_CACHE_VERSION_KEY)
    except Exception:
        cache.set(NEWS_CACHE_VERSION_KEY, _get_cache_version() + 1, timeout=None)


def _canonicalize_url(url: str) -> str:
    parsed = urllib.parse.urlparse(url.strip())
    qs = urllib.parse.parse_qsl(parsed.query, keep_blank_values=False)
    filtered_qs = [(k, v) for k, v in qs if not k.lower().startswith("utm_")]
    clean = parsed._replace(
        scheme=parsed.scheme.lower(),
        netloc=parsed.netloc.lower(),
        query=urllib.parse.urlencode(filtered_qs),
        fragment="",
    )
    return urllib.parse.urlunparse(clean)


def _hash_str(val: str) -> str:
    return hashlib.sha256(val.encode("utf-8")).hexdigest()


BREAKING_URGENCY_KEYWORDS = (
    "breaking", "urgent", "just in", "emergency", "earthquake",
    "evacuation", "ceasefire", "resigns", "attack", "explosion",
    "crash", "outbreak", "declared", "martial law", "sanctions",
)


def _is_genuinely_breaking(headline: str, age_hours: float, corroboration_count: int = 1) -> bool:
    low = headline.lower()
    has_urgency = any(kw in low for kw in BREAKING_URGENCY_KEYWORDS)
    if has_urgency and age_hours <= 12.0:
        return True
    if age_hours <= 1.5 and corroboration_count >= 2:
        return True
    return False


def _normalize_headline_tokens(headline: str) -> list[str]:
    stop = {"the", "a", "an", "in", "on", "at", "to", "for", "of", "and", "or", "is", "are", "with", "as", "by", "from"}
    words = re.findall(r"[a-z0-9]+", headline.lower())
    return [w for w in words if len(w) > 2 and w not in stop]


def _compute_cluster_id(headline: str) -> str:
    tokens = sorted(set(_normalize_headline_tokens(headline)))[:5]
    if not tokens:
        return _hash_str(headline.lower())[:16]
    return _hash_str(" ".join(tokens))[:16]


def _summarize_article(headline: str, summary_hint: str, source_name: str) -> str:
    """
    Generate an attribution-safe summary. Uses summary_hint or Gemini when configured,
    never inventing facts outside the provided source snippet.
    """
    hint = sanitize_text(summary_hint, max_len=600)
    if hint and len(hint) >= 50 and hint.lower() != headline.lower():
        return hint
    api_key = credential_manager.get_api_key("GEMINI_API_KEY")
    if api_key and hint:
        try:
            model = os.environ.get("GEMINI_MODEL", "gemini-flash-lite-latest")
            endpoint = (
                "https://generativelanguage.googleapis.com/v1beta/models/"
                f"{model}:generateContent?key={api_key}"
            )
            prompt = (
                "Summarize this news item in 2 concise, factual sentences based ONLY on the "
                "provided headline and snippet. Do not invent facts or claims.\n"
                f"Publisher: {source_name}\nHeadline: {headline}\nSnippet: {hint}"
            )
            resp = requests.post(
                endpoint,
                json={"contents": [{"parts": [{"text": prompt}]}]},
                timeout=12,
            )
            if resp.ok:
                text = (
                    resp.json()
                    .get("candidates", [{}])[0]
                    .get("content", {})
                    .get("parts", [{}])[0]
                    .get("text", "")
                )
                cleaned = sanitize_text(text, max_len=500)
                if cleaned:
                    return cleaned
        except Exception:
            pass
    if hint:
        return hint
    return f"Reported by {source_name}: {headline}."


def _sync_to_mongodb(articles: list[GlobalNewsArticle]):
    """Best-effort upsert to MongoDB news_articles collection with indexes."""
    if not articles:
        return
    try:
        from apps.messaging.mongodb_client import get_db

        db = get_db()
        col = db["news_articles"]
        col.create_index([("published_at", -1), ("id", -1)])
        col.create_index("country")
        col.create_index("region")
        col.create_index("category")
        col.create_index("language")
        col.create_index("cluster_id")
        for art in articles:
            doc = serialize_article(art, bookmarked=False)
            col.update_one({"id": doc["id"]}, {"$set": doc}, upsert=True)
    except Exception as exc:
        logger.debug("MongoDB news_articles sync skipped: %s", exc)


def ingest_global_news() -> dict:
    """
    Execute the full global news intelligence pipeline:
    Provider Collection -> Normalization & SSRF check -> Country/Category/Language ->
    Deduplication (URL + same-publisher headline/time proximity) ->
    Story Clustering & Related Coverage -> Summarization -> Storage.
    """
    t0 = time.perf_counter()
    raw_items = collect_all_providers()
    ingested_count = 0
    deduped_count = 0
    duplicate_candidates = 0
    touched_articles: list[GlobalNewsArticle] = []
    now = datetime.now(timezone.utc)

    for item in raw_items:
        source_url = item.get("source_url", "")
        if not validate_external_url(source_url):
            continue
        canon_url = _canonicalize_url(source_url)
        url_hash = _hash_str(canon_url)
        headline = sanitize_text(item.get("headline", ""), max_len=480)
        if not headline:
            continue

        if GlobalNewsArticle.objects.filter(url_hash=url_hash).exists():
            duplicate_candidates += 1
            deduped_count += 1
            continue

        headline_hash = _hash_str(headline.lower())
        source_name = sanitize_text(item.get("source_name") or "Global Wire", max_len=140)
        pub_at = item.get("published_at") or now
        if pub_at.tzinfo is None:
            pub_at = pub_at.replace(tzinfo=timezone.utc)

        # Same-publisher + same-headline within ±24h deduplication (prevents syndicated mirror duplicates)
        window_start = pub_at - timedelta(hours=24)
        window_end = pub_at + timedelta(hours=24)
        if GlobalNewsArticle.objects.filter(
            headline_hash=headline_hash,
            source_name__iexact=source_name,
            published_at__gte=window_start,
            published_at__lte=window_end,
        ).exists():
            duplicate_candidates += 1
            deduped_count += 1
            continue

        cluster_id = _compute_cluster_id(headline)
        combined_text = f"{headline} {item.get('summary_hint', '')}"

        country_code, country_name, region = detect_country_and_region(
            combined_text, item.get("country_hint", "")
        )
        cat_slug, cat_name, subcat = classify_category(
            combined_text, item.get("category_hint", "")
        )

        age_hours = max(0.0, (now - pub_at).total_seconds() / 3600.0)

        # Story clustering & corroboration across independent publishers (within ±48h)
        siblings = list(
            GlobalNewsArticle.objects.filter(
                cluster_id=cluster_id,
                published_at__gte=pub_at - timedelta(hours=48),
            )
        )
        other_publishers = sorted(
            {s.source_name for s in siblings if s.source_name.lower() != source_name.lower()}
        )
        corroboration_count = 1 + len(other_publishers)
        is_breaking = _is_genuinely_breaking(headline, age_hours, corroboration_count)
        is_trending = corroboration_count >= 2 or age_hours <= 6.0

        labels = classify_editorial_labels(combined_text, cat_name, is_breaking, is_trending)
        if corroboration_count >= 2 and "Verified Sources" not in labels:
            labels.append("Verified Sources")

        importance = round(
            min(1.0, (0.5 if is_breaking else 0.2) + 0.15 * corroboration_count + max(0.0, 0.35 - age_hours * 0.01)),
            3,
        )
        nova_summary = _summarize_article(headline, item.get("summary_hint", ""), source_name)

        article = GlobalNewsArticle.objects.create(
            url_hash=url_hash,
            headline_hash=headline_hash,
            cluster_id=cluster_id,
            headline=headline,
            nova_summary=nova_summary,
            source_name=source_name,
            source_url=canon_url,
            image_url=item.get("image_url", "")[:950],
            provider=item.get("provider", "rss_wire"),
            country=country_code,
            country_name=country_name,
            region=region,
            category=cat_slug,
            subcategory=subcat,
            topic=cat_name,
            language=item.get("language", "en")[:12],
            labels=labels,
            also_reported_by=other_publishers,
            corroboration_count=corroboration_count,
            importance_score=importance,
            is_breaking=is_breaking,
            is_trending=is_trending,
            published_at=pub_at,
        )
        touched_articles.append(article)
        ingested_count += 1

        # Update sibling articles in the same cluster so corroboration stays symmetric
        if siblings:
            all_cluster_sources = {source_name} | {s.source_name for s in siblings}
            for sib in siblings:
                sib_others = sorted(s for s in all_cluster_sources if s.lower() != sib.source_name.lower())
                sib_corr = 1 + len(sib_others)
                sib_labels = list(sib.labels or [])
                if sib_corr >= 2 and "Verified Sources" not in sib_labels:
                    sib_labels.append("Verified Sources")
                sib.also_reported_by = sib_others
                sib.corroboration_count = sib_corr
                sib.is_trending = True
                sib.labels = sib_labels
                sib.save(update_fields=["also_reported_by", "corroboration_count", "is_trending", "labels", "updated_at"])

    if ingested_count > 0:
        _bump_cache_version()
        _sync_to_mongodb(touched_articles)

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
    providers_health = credential_manager.get_health_summary()
    ing_metrics = dict(
        cache.get("nexus_ai_pulse:ingest_metrics")
        or {
            "duplicate_candidates_detected": 0,
            "duplicates_removed": 0,
            "articles_retained": 0,
            "last_successful_ingestion": None,
            "last_processing_latency_ms": 0.0,
            "provider_runs": {},
        }
    )
    ing_metrics["duplicate_candidates_detected"] = ing_metrics.get("duplicate_candidates_detected", 0) + duplicate_candidates
    ing_metrics["duplicates_removed"] = ing_metrics.get("duplicates_removed", 0) + deduped_count
    ing_metrics["articles_retained"] = ing_metrics.get("articles_retained", 0) + ingested_count
    ing_metrics["last_successful_ingestion"] = datetime.now(timezone.utc).isoformat()
    ing_metrics["last_processing_latency_ms"] = elapsed_ms

    p_runs = dict(ing_metrics.get("provider_runs") or {})
    for pname, pinfo in providers_health.items():
        st = pinfo.get("status")
        if st in ("ok", "error"):
            entry = dict(p_runs.get(pname) or {"success": 0, "failure": 0})
            if st == "ok":
                entry["success"] += 1
            else:
                entry["failure"] += 1
            total_p = entry["success"] + entry["failure"]
            entry["success_rate_pct"] = round((entry["success"] / total_p) * 100, 1) if total_p else 100.0
            p_runs[pname] = entry
    ing_metrics["provider_runs"] = p_runs
    cache.set("nexus_ai_pulse:ingest_metrics", ing_metrics, timeout=None)

    return {
        "fetched": len(raw_items),
        "ingested": ingested_count,
        "deduped": deduped_count,
        "processing_latency_ms": elapsed_ms,
        "total_articles": GlobalNewsArticle.objects.count(),
        "providers": providers_health,
    }


def encode_cursor(published_at: datetime, article_id: str) -> str:
    payload = json.dumps({"published_at": published_at.isoformat(), "id": str(article_id)})
    return base64.urlsafe_b64encode(payload.encode("utf-8")).decode("ascii")


def decode_cursor(cursor_str: str) -> tuple[datetime, str] | None:
    if not cursor_str:
        return None
    try:
        raw = base64.urlsafe_b64decode(cursor_str.encode("ascii")).decode("utf-8")
        data = json.loads(raw)
        dt = parse_datetime(data["published_at"])
        if dt is None:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt, str(data["id"])
    except Exception:
        return None


TRANSLATION_VERSION = 1
TRANSLATION_METRICS_KEY = "nexus_ai_pulse:translation_metrics"
GEMINI_COOLDOWN_KEY = "nexus_ai_pulse:gemini_cooldown_until"


def _record_translation_metric(*, cache_hits: int = 0, translated: int = 0, failures: int = 0, latency_ms: float = 0.0, tokens: int = 0):
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    m = cache.get(TRANSLATION_METRICS_KEY) or {
        "cache_hits": 0,
        "translated_count": 0,
        "failure_count": 0,
        "total_latency_ms": 0.0,
        "remote_calls": 0,
        "estimated_tokens": 0,
        "daily_date": today_str,
        "daily_tokens": 0,
    }
    if m.get("daily_date") != today_str:
        m["daily_date"] = today_str
        m["daily_tokens"] = 0
    m["cache_hits"] += cache_hits
    m["translated_count"] += translated
    m["failure_count"] += failures
    if latency_ms > 0:
        m["total_latency_ms"] += latency_ms
        m["remote_calls"] += 1
    m["estimated_tokens"] += tokens
    m["daily_tokens"] = m.get("daily_tokens", 0) + tokens
    cache.set(TRANSLATION_METRICS_KEY, m, timeout=None)


def get_translation_metrics() -> dict:
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    m = cache.get(TRANSLATION_METRICS_KEY) or {
        "cache_hits": 0,
        "translated_count": 0,
        "failure_count": 0,
        "total_latency_ms": 0.0,
        "remote_calls": 0,
        "estimated_tokens": 0,
        "daily_date": today_str,
        "daily_tokens": 0,
    }
    attempts = m["translated_count"] + m["failure_count"]
    success_rate = round((m["translated_count"] / attempts) * 100, 1) if attempts > 0 else 100.0
    failure_rate = round(100.0 - success_rate, 1) if attempts > 0 else 0.0
    avg_latency = round(m["total_latency_ms"] / m["remote_calls"], 1) if m["remote_calls"] > 0 else 0.0
    est_cost = round((m["estimated_tokens"] / 1_000_000) * 0.15, 6)
    daily_tokens = m.get("daily_tokens", 0) if m.get("daily_date") == today_str else 0
    daily_cost = round((daily_tokens / 1_000_000) * 0.15, 6)
    cooldown_until = cache.get(GEMINI_COOLDOWN_KEY)
    in_cooldown = bool(cooldown_until and time.time() < float(cooldown_until))
    return {
        "cache_hits": m["cache_hits"],
        "translated_count": m["translated_count"],
        "failure_count": m["failure_count"],
        "success_rate_pct": success_rate,
        "failure_rate_pct": failure_rate,
        "avg_latency_ms": avg_latency,
        "estimated_tokens": m["estimated_tokens"],
        "estimated_cost_usd": est_cost,
        "daily_tokens": daily_tokens,
        "daily_cost_usd": daily_cost,
        "quota_status": "cooldown" if in_cooldown else "ready",
        "quota_cooldown_until": datetime.fromtimestamp(float(cooldown_until), tz=timezone.utc).isoformat() if in_cooldown else None,
        "stored_translations": NewsTranslation.objects.filter(translation_status="completed").count(),
        "pending_translations": NewsTranslation.objects.filter(translation_status="pending").count(),
    }


def _translate_batch_via_gemini(articles: list[GlobalNewsArticle], target_lang: str) -> dict[str, dict]:
    """
    Translate headline, summary, and topic for a batch of articles into `target_lang`
    in one Gemini API call. Respects HTTP 429 cooldowns and never translates publisher names or URLs.
    """
    if not articles:
        return {}
    cooldown_until = cache.get(GEMINI_COOLDOWN_KEY)
    if cooldown_until and time.time() < float(cooldown_until):
        _record_translation_metric(failures=len(articles))
        return {}

    api_key = credential_manager.get_api_key("GEMINI_API_KEY")
    if not api_key:
        _record_translation_metric(failures=len(articles))
        return {}
    lang_name = LANGUAGE_BY_CODE.get(target_lang, {}).get("name", target_lang)
    items_payload = [
        {
            "i": idx,
            "title": a.headline,
            "summary": a.nova_summary[:220],
            "category": a.topic or a.category,
        }
        for idx, a in enumerate(articles)
    ]
    prompt = (
        f"Translate each item's title, summary, and category into {lang_name} ({target_lang}). "
        'Return ONLY a JSON array of objects: [{"i": 0, "title": "...", "summary": "...", "category": "..."}]. '
        "Keep proper nouns and numbers accurate; do not add new facts.\n\n"
        + json.dumps(items_payload, ensure_ascii=False)
    )
    t0 = time.perf_counter()
    model = os.environ.get("GEMINI_MODEL", "gemini-flash-lite-latest")
    endpoint = (
        "https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent?key={api_key}"
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json"},
    }
    resp = None
    last_exc = None
    try:
        resp = requests.post(endpoint, json=payload, timeout=15)
    except Exception as exc:
        last_exc = exc
    try:
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        if resp is None:
            raise last_exc or RuntimeError("No response from Gemini")
        if resp.status_code == 429:
            retry_after = 60
            try:
                retry_after = max(15, int(resp.headers.get("Retry-After", 60)))
            except Exception:
                retry_after = 60
            cache.set(GEMINI_COOLDOWN_KEY, time.time() + retry_after, timeout=retry_after)
            credential_manager.record_status("gemini", "rate_limited", f"HTTP 429 cooldown {retry_after}s")
            _record_translation_metric(failures=len(articles), latency_ms=elapsed_ms)
            return {}
        if not resp.ok:
            logger.warning("Gemini translation HTTP %s: %s", resp.status_code, resp.text[:200])
            _record_translation_metric(failures=len(articles), latency_ms=elapsed_ms)
            return {}
        data = resp.json()
        text = (
            data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "")
        ).strip()
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.DOTALL).strip()
        parsed = json.loads(text)
        mapped: dict[str, dict] = {}
        if isinstance(parsed, list):
            for entry in parsed:
                if isinstance(entry, dict) and isinstance(entry.get("i"), int):
                    idx = entry["i"]
                    if 0 <= idx < len(articles):
                        mapped[str(articles[idx].id)] = entry
        elif isinstance(parsed, dict):
            mapped = parsed
        else:
            _record_translation_metric(failures=len(articles), latency_ms=elapsed_ms)
            return {}
        usage = data.get("usageMetadata") or {}
        total_toks = int(usage.get("totalTokenCount") or (len(prompt) + len(text)) // 4)
        credential_manager.record_status("gemini", "ok", "Translation operational")
        _record_translation_metric(
            translated=len(mapped),
            failures=max(0, len(articles) - len(mapped)),
            latency_ms=elapsed_ms,
            tokens=total_toks,
        )
        return mapped
    except Exception as exc:
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        logger.warning("Batch translation to %s failed: %s", target_lang, exc)
        _record_translation_metric(failures=len(articles), latency_ms=elapsed_ms)
        return {}


def get_or_create_translations(
    articles: list[GlobalNewsArticle],
    target_lang: str,
    allow_remote: bool = True,
    max_remote_batch: int = 10,
) -> dict[str, NewsTranslation]:
    """
    Centralized, shared translation lookup/cache across all NOVA users.
    10,000 users requesting Tamil reuse the exact same NewsTranslation rows.
    """
    if not target_lang or target_lang in ("original", "all") or not articles:
        return {}

    need_translation = [a for a in articles if a.language.lower() != target_lang.lower()]
    if not need_translation:
        return {}

    art_ids = [a.id for a in need_translation]
    existing = {
        str(tr.article_id): tr
        for tr in NewsTranslation.objects.filter(
            article_id__in=art_ids,
            language_code=target_lang,
            translation_version=TRANSLATION_VERSION,
        )
    }

    missing = sorted(
        [
            a for a in need_translation
            if str(a.id) not in existing or existing[str(a.id)].translation_status != "completed"
        ],
        key=lambda a: (not a.is_breaking, -a.published_at.timestamp()),
    )

    if missing and allow_remote:
        to_translate = missing[:max_remote_batch]
        translated_map = _translate_batch_via_gemini(to_translate, target_lang)
        for art in to_translate:
            aid = str(art.id)
            t_data = translated_map.get(aid)
            if isinstance(t_data, dict) and t_data.get("title"):
                tr, _ = NewsTranslation.objects.update_or_create(
                    article=art,
                    language_code=target_lang,
                    translation_version=TRANSLATION_VERSION,
                    defaults={
                        "translated_title": sanitize_text(t_data["title"], max_len=480),
                        "translated_summary": sanitize_text(t_data.get("summary") or art.nova_summary, max_len=1000),
                        "translated_category": sanitize_text(t_data.get("category") or art.topic, max_len=75),
                        "translation_status": "completed",
                        "translation_model": os.environ.get("GEMINI_MODEL", "gemini-flash-lite-latest"),
                    },
                )
            else:
                tr, _ = NewsTranslation.objects.get_or_create(
                    article=art,
                    language_code=target_lang,
                    translation_version=TRANSLATION_VERSION,
                    defaults={
                        "translated_title": "",
                        "translated_summary": "",
                        "translated_category": "",
                        "translation_status": "pending",
                    },
                )
            existing[aid] = tr

    return existing


def serialize_article(
    article: GlobalNewsArticle,
    bookmarked: bool = False,
    translation: NewsTranslation | None = None,
    requested_lang: str = "",
) -> dict:
    country_meta = COUNTRY_BY_CODE.get(article.country, {"flag": "🌍", "name": article.country_name})
    is_translated = bool(translation and translation.translation_status == "completed" and translation.translated_title)
    if is_translated:
        display_headline = translation.translated_title
        display_summary = translation.translated_summary or article.nova_summary
        display_topic = translation.translated_category or article.topic
        display_lang = translation.language_code
        tr_status = "completed"
    elif requested_lang and requested_lang not in ("original", "all", article.language):
        display_headline = article.headline
        display_summary = article.nova_summary
        display_topic = article.topic
        display_lang = article.language
        tr_status = "pending"
    else:
        display_headline = article.headline
        display_summary = article.nova_summary
        display_topic = article.topic
        display_lang = article.language
        tr_status = "original"

    return {
        "id": str(article.id),
        "headline": display_headline,
        "nova_summary": display_summary,
        "original_headline": article.headline,
        "original_summary": article.nova_summary,
        "original_language": article.language,
        "display_language": display_lang,
        "is_translated": is_translated,
        "translation_status": tr_status,
        "source_name": article.source_name,
        "source_url": article.source_url,
        "source_logo": article.source_logo,
        "image_url": article.image_url,
        "provider": article.provider,
        "country": article.country,
        "country_name": article.country_name,
        "country_flag": country_meta.get("flag", "🌍"),
        "region": article.region,
        "category": article.category,
        "subcategory": article.subcategory,
        "topic": display_topic,
        "language": article.language,
        "labels": article.labels or [],
        "also_reported_by": article.also_reported_by or [],
        "corroboration_count": article.corroboration_count,
        "importance_score": article.importance_score,
        "is_breaking": article.is_breaking,
        "is_trending": article.is_trending,
        "aggregated_by": "NOVA AI Pulse",
        "published_at": article.published_at.isoformat(),
        "updated_at": article.updated_at.isoformat() if article.updated_at else article.published_at.isoformat(),
        "is_bookmarked": bookmarked,
    }


def query_global_news(
    *,
    category: str = "",
    country: str = "",
    region: str = "",
    language: str = "",
    label: str = "",
    breaking: bool = False,
    trending: bool = False,
    q: str = "",
    cursor: str = "",
    limit: int = 20,
    lang: str = "",
    user=None,
) -> dict:
    """
    Return cursor-paginated common global news feed shared across all NOVA users.
    Caches common feed results in shared Django cache, then overlays centralized
    translations (for `lang` or user's preferred_language) and user-specific bookmarks.
    """
    limit = max(1, min(int(limit or 20), 50))
    target_lang = (lang or "").strip().lower()
    if not target_lang and user and getattr(user, "is_authenticated", False):
        target_lang = (getattr(user, "preferred_language", "en") or "en").strip().lower()

    cache_ver = _get_cache_version()
    cache_key = (
        f"nexus_ai_pulse:v{cache_ver}:{category}:{country}:{region}:{language}:"
        f"{label}:{int(breaking)}:{int(trending)}:{q}:{cursor}:{limit}"
    )
    cached = cache.get(cache_key)
    page_items = None
    if cached is None:
        qs = GlobalNewsArticle.objects.all()
        if category and category.lower() != "all":
            qs = qs.filter(category__iexact=category.strip())
        if country and country.lower() != "all":
            qs = qs.filter(country__iexact=country.strip())
        if region and region.lower() != "all":
            qs = qs.filter(region__iexact=region.strip())
        if language and language.lower() != "all":
            qs = qs.filter(language__iexact=language.strip())
        if breaking:
            qs = qs.filter(is_breaking=True)
        if trending:
            qs = qs.filter(is_trending=True)
        if label:
            qs = qs.filter(labels__icontains=label.strip())
        if q:
            qs = qs.filter(
                Q(headline__icontains=q.strip())
                | Q(nova_summary__icontains=q.strip())
                | Q(source_name__icontains=q.strip())
            )

        decoded = decode_cursor(cursor)
        if decoded:
            c_dt, c_id = decoded
            qs = qs.filter(
                Q(published_at__lt=c_dt)
                | Q(published_at=c_dt, id__lt=c_id)
            )

        items = list(qs.order_by("-published_at", "-id")[: limit + 1])
        has_next = len(items) > limit
        page_items = items[:limit]
        next_cursor = (
            encode_cursor(page_items[-1].published_at, str(page_items[-1].id))
            if has_next and page_items
            else None
        )
        cached = {
            "results": [serialize_article(a, bookmarked=False) for a in page_items],
            "pagination": {
                "limit": limit,
                "next_cursor": next_cursor,
                "has_next": has_next,
            },
        }
        cache.set(cache_key, cached, timeout=COMMON_FEED_CACHE_TTL)

    results = [dict(item) for item in cached["results"]]

    # Overlay centralized translations when target_lang != original
    if target_lang and target_lang not in ("original", "all") and results:
        if page_items is None:
            art_ids = [item["id"] for item in results]
            art_map = {str(a.id): a for a in GlobalNewsArticle.objects.filter(id__in=art_ids)}
            page_items = [art_map[item["id"]] for item in results if item["id"] in art_map]
        tr_map = get_or_create_translations(page_items, target_lang, allow_remote=True, max_remote_batch=1)
        pending_ids = [
            item["id"] for item in results
            if item["original_language"].lower() != target_lang and item["id"] not in tr_map
        ]
        if pending_ids:
            try:
                from .tasks import task_translate_articles
                task_translate_articles.delay(pending_ids[:10], target_lang)
            except Exception:
                pass
        for item in results:
            if item["original_language"].lower() == target_lang:
                continue
            tr = tr_map.get(item["id"])
            if tr and tr.translation_status == "completed" and tr.translated_title:
                item["headline"] = tr.translated_title
                item["nova_summary"] = tr.translated_summary or item["original_summary"]
                item["topic"] = tr.translated_category or item["topic"]
                item["display_language"] = tr.language_code
                item["is_translated"] = True
                item["translation_status"] = "completed"
            else:
                item["is_translated"] = False
                item["translation_status"] = "pending"

    # Overlay user-specific bookmark state without mutating cached common dict
    if user and getattr(user, "is_authenticated", False) and results:
        art_ids = [item["id"] for item in results]
        saved_ids = {
            str(aid)
            for aid in SavedNewsArticle.objects.filter(
                user=user, article_id__in=art_ids
            ).values_list("article_id", flat=True)
        }
        for item in results:
            item["is_bookmarked"] = item["id"] in saved_ids

    return {
        "results": results,
        "pagination": dict(cached["pagination"]),
        "display_language": target_lang or "en",
    }


def ask_nova_ai_about_article(article: GlobalNewsArticle, question: str, lang: str = "en") -> dict:
    """Answer user questions grounded strictly in the article's attributed summary and metadata, in `lang`."""
    q_clean = sanitize_text(question, max_len=400)
    if not q_clean:
        return {"answer": "Please enter a question about this story.", "grounded": True}

    target_lang = (lang or "en").strip().lower()
    lang_name = LANGUAGE_BY_CODE.get(target_lang, {}).get("name", "English")

    api_key = credential_manager.get_api_key("GEMINI_API_KEY")
    if api_key:
        try:
            model = os.environ.get("GEMINI_MODEL", "gemini-flash-lite-latest")
            endpoint = (
                "https://generativelanguage.googleapis.com/v1beta/models/"
                f"{model}:generateContent?key={api_key}"
            )
            prompt = (
                f"You are NOVA AI Pulse. Answer the user's question concisely in {lang_name} ({target_lang}) "
                "using ONLY the information below. Always keep the original publisher name untranslated. "
                "If the answer is not in the provided context, state that clearly.\n\n"
                f"Publisher: {article.source_name}\n"
                f"Country/Region: {article.country_name} ({article.region})\n"
                f"Category: {article.topic}\n"
                f"Headline: {article.headline}\n"
                f"Summary: {article.nova_summary}\n"
                f"Also reported by: {', '.join(article.also_reported_by or []) or 'None'}\n\n"
                f"Question: {q_clean}"
            )
            resp = requests.post(
                endpoint,
                json={"contents": [{"parts": [{"text": prompt}]}]},
                timeout=15,
            )
            if resp.ok:
                text = (
                    resp.json()
                    .get("candidates", [{}])[0]
                    .get("content", {})
                    .get("parts", [{}])[0]
                    .get("text", "")
                )
                cleaned = sanitize_text(text, max_len=1000)
                if cleaned:
                    return {
                        "answer": cleaned,
                        "source_name": article.source_name,
                        "source_url": article.source_url,
                        "grounded": True,
                    }
        except Exception:
            pass

    fallback = (
        f"Based on {article.source_name}'s reporting ({article.country_name} · {article.topic}): "
        f"{article.nova_summary} You can read the full report directly at {article.source_name}."
    )
    return {
        "answer": fallback,
        "source_name": article.source_name,
        "source_url": article.source_url,
        "grounded": True,
    }


def recluster_recent_stories(refresh_trending_only: bool = False) -> dict:
    """Periodic job (15m / 30m): update story corroboration & trending status."""
    since = datetime.now(timezone.utc) - timedelta(hours=24)
    recent = list(GlobalNewsArticle.objects.filter(published_at__gte=since))
    clusters: dict[str, list[GlobalNewsArticle]] = {}
    for art in recent:
        clusters.setdefault(art.cluster_id, []).append(art)

    updated = 0
    for cid, members in clusters.items():
        if len(members) < 2:
            continue
        sources = {m.source_name for m in members}
        for m in members:
            others = sorted(s for s in sources if s.lower() != m.source_name.lower())
            corr = 1 + len(others)
            if not refresh_trending_only and (m.corroboration_count != corr or not m.is_trending):
                labels = list(m.labels or [])
                if corr >= 2 and "Verified Sources" not in labels:
                    labels.append("Verified Sources")
                m.also_reported_by = others
                m.corroboration_count = corr
                m.is_trending = True
                m.labels = labels
                m.save(update_fields=["also_reported_by", "corroboration_count", "is_trending", "labels", "updated_at"])
                updated += 1
            elif refresh_trending_only and not m.is_trending:
                m.is_trending = True
                m.save(update_fields=["is_trending", "updated_at"])
                updated += 1

    if updated > 0:
        _bump_cache_version()
    return {"checked": len(recent), "updated": updated}


def refresh_common_news_cache() -> None:
    _bump_cache_version()


def generate_and_store_scheduled_briefing(edition: str = "morning") -> ScheduledBriefing:
    """Generate and persist a scheduled common global briefing (6 AM / 12 PM / 6 PM / 10 PM IST)."""
    since = datetime.now(timezone.utc) - timedelta(hours=48)
    top = list(
        GlobalNewsArticle.objects.filter(published_at__gte=since)
        .order_by("-importance_score", "-published_at")[:8]
    )
    if not top:
        top = list(GlobalNewsArticle.objects.order_by("-importance_score", "-published_at")[:8])

    bullets = [
        f"{COUNTRY_BY_CODE.get(a.country, {}).get('flag', '🌍')} [{a.source_name}] {a.headline}"
        for a in top
    ]
    audio_script = (
        f"Welcome to your NOVA AI Pulse {edition.capitalize()} Global Briefing. "
        + " ".join(f"From {a.source_name}: {a.headline}. {a.nova_summary}" for a in top[:5])
    )
    return ScheduledBriefing.objects.create(
        edition=edition,
        scheduled_for=datetime.now(timezone.utc),
        highlights=bullets,
        audio_script=audio_script,
        story_ids=[str(a.id) for a in top],
    )


def get_publishing_schedule(user_timezone: str = "Asia/Kolkata") -> dict:
    """Return continuous ingestion intervals and scheduled editorial briefings localized to user_timezone."""
    tz_name = (user_timezone or "").strip() or "Asia/Kolkata"
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz_name = "Asia/Kolkata"
        tz = ZoneInfo("Asia/Kolkata")

    ist = ZoneInfo("Asia/Kolkata")
    now_ist = datetime.now(ist)
    editions = [
        ("morning", "Global Morning Briefing", 6, 0),
        ("midday", "Midday Briefing", 12, 0),
        ("evening", "Evening Briefing", 18, 0),
        ("recap", "Daily Global Recap", 22, 0),
    ]
    briefing_times = []
    for key, label, hour, minute in editions:
        dt_ist = now_ist.replace(hour=hour, minute=minute, second=0, microsecond=0)
        dt_user = dt_ist.astimezone(tz)
        briefing_times.append({
            "edition": key,
            "label": label,
            "ist_time": f"{dt_ist.strftime('%I:%M %p').lstrip('0')} IST",
            "local_time": dt_user.strftime("%I:%M %p %Z").lstrip("0"),
        })

    return {
        "user_timezone": tz_name,
        "continuous_intervals": [
            {"interval": "Every 5 min", "activity": "Check breaking news (polling)"},
            {"interval": "Every 10 min", "activity": "Fetch new global news"},
            {"interval": "Every 15 min", "activity": "Deduplicate and cluster stories"},
            {"interval": "Every 30 min", "activity": "Refresh trending news"},
            {"interval": "Every 1 hour", "activity": "Refresh category & country feeds"},
        ],
        "scheduled_briefings": briefing_times,
    }


def get_daily_briefing(lang: str = "en", user_timezone: str = "UTC") -> dict:
    """Return the common global AI Daily Briefing & audio script, translated & localized to user timezone."""
    since = datetime.now(timezone.utc) - timedelta(hours=48)
    top = list(
        GlobalNewsArticle.objects.filter(published_at__gte=since)
        .order_by("-importance_score", "-published_at")[:8]
    )
    if not top:
        top = list(GlobalNewsArticle.objects.order_by("-importance_score", "-published_at")[:8])

    target_lang = (lang or "en").strip().lower()
    tr_map = (
        get_or_create_translations(top, target_lang, allow_remote=True, max_remote_batch=2)
        if target_lang not in ("", "en", "original", "all")
        else {}
    )

    serialized_stories = [
        serialize_article(a, translation=tr_map.get(str(a.id)), requested_lang=target_lang)
        for a in top
    ]
    bullets = [
        f"{s['country_flag']} [{s['source_name']}] {s['headline']}"
        for s in serialized_stories
    ]
    audio_script = (
        "Welcome to your NOVA AI Pulse Global Daily Briefing. "
        + " ".join(f"From {s['source_name']}: {s['headline']}. {s['nova_summary']}" for s in serialized_stories[:5])
    )
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "display_language": target_lang or "en",
        "story_count": len(serialized_stories),
        "highlights": bullets,
        "audio_script": audio_script,
        "stories": serialized_stories,
        "schedule": get_publishing_schedule(user_timezone=user_timezone),
    }


def get_news_metadata() -> dict:
    return {
        "countries": COUNTRIES,
        "regions": REGIONS,
        "categories": CATEGORIES,
        "labels": EDITORIAL_LABELS,
        "languages": LANGUAGES,
        "providers": credential_manager.get_health_summary(),
    }


def get_coverage_analytics() -> dict:
    """
    Public editorial & geographic coverage analytics (no operational secrets/worker internals).
    Powers the Global Coverage Map, Language Coverage, Source Diversity, Category Distribution,
    and Regional Freshness views.
    """
    now = datetime.now(timezone.utc)
    all_articles = list(GlobalNewsArticle.objects.all().order_by("-published_at"))
    total = len(all_articles)

    completed_tr_article_ids = set(
        str(aid)
        for aid in NewsTranslation.objects.filter(translation_status="completed")
        .values_list("article_id", flat=True)
        .distinct()
    )
    translated_langs = sorted(
        set(
            NewsTranslation.objects.filter(translation_status="completed")
            .values_list("language_code", flat=True)
            .distinct()
        )
    )
    orig_langs = sorted({a.language for a in all_articles if a.language})

    # Per-country coverage
    by_country: dict[str, list[GlobalNewsArticle]] = {}
    by_region: dict[str, list[GlobalNewsArticle]] = {}
    by_source: dict[str, int] = {}
    by_category: dict[str, int] = {}

    for art in all_articles:
        by_country.setdefault(art.country, []).append(art)
        by_region.setdefault(art.region, []).append(art)
        by_source[art.source_name] = by_source.get(art.source_name, 0) + 1
        by_category[art.category] = by_category.get(art.category, 0) + 1

    countries_detail = []
    for code, arts in by_country.items():
        c_meta = COUNTRY_BY_CODE.get(code, {"name": arts[0].country_name, "flag": "🌍", "region": arts[0].region})
        latest = arts[0]
        cat_counts: dict[str, int] = {}
        for a in arts:
            cat_counts[a.topic or a.category] = cat_counts.get(a.topic or a.category, 0) + 1
        dom_cats = [k for k, _ in sorted(cat_counts.items(), key=lambda x: -x[1])[:3]]
        tr_count = sum(1 for a in arts if str(a.id) in completed_tr_article_ids)
        ages = [max(0.0, (now - a.published_at).total_seconds() / 60.0) for a in arts]
        countries_detail.append({
            "code": code,
            "name": c_meta.get("name", arts[0].country_name),
            "flag": c_meta.get("flag", "🌍"),
            "region": c_meta.get("region", arts[0].region),
            "story_count": len(arts),
            "latest_story": {
                "id": str(latest.id),
                "headline": latest.headline,
                "source_name": latest.source_name,
                "published_at": latest.published_at.isoformat(),
            },
            "publishers": sorted({a.source_name for a in arts}),
            "dominant_categories": dom_cats,
            "original_languages": sorted({a.language for a in arts}),
            "translation_coverage_pct": round((tr_count / len(arts)) * 100, 1) if arts else 0.0,
            "avg_freshness_minutes": round(sum(ages) / len(ages), 1) if ages else 0.0,
        })
    countries_detail.sort(key=lambda x: -x["story_count"])

    region_freshness = []
    for reg, arts in by_region.items():
        ages = [max(0.0, (now - a.published_at).total_seconds() / 60.0) for a in arts]
        region_freshness.append({
            "region": reg,
            "story_count": len(arts),
            "avg_freshness_minutes": round(sum(ages) / len(ages), 1) if ages else 0.0,
            "freshest_minutes": round(min(ages), 1) if ages else 0.0,
        })
    region_freshness.sort(key=lambda x: -x["story_count"])

    source_diversity = [
        {
            "source_name": name,
            "count": cnt,
            "share_pct": round((cnt / total) * 100, 1) if total else 0.0,
        }
        for name, cnt in sorted(by_source.items(), key=lambda x: -x[1])[:12]
    ]

    category_distribution = [
        {
            "category": slug,
            "count": cnt,
            "share_pct": round((cnt / total) * 100, 1) if total else 0.0,
        }
        for slug, cnt in sorted(by_category.items(), key=lambda x: -x[1])
    ]

    return {
        "total_articles": total,
        "countries_covered_count": len([c for c in countries_detail if c["code"] != "GL"]),
        "countries": countries_detail,
        "region_freshness": region_freshness,
        "source_diversity": source_diversity,
        "unique_publishers_count": len(by_source),
        "category_distribution": category_distribution,
        "language_coverage": {
            "supported_languages_count": len(LANGUAGES),
            "original_languages": orig_langs,
            "translated_languages": translated_langs,
            "translated_languages_count": len(translated_langs),
            "translation_coverage_pct": round((len(completed_tr_article_ids) / total) * 100, 1) if total else 0.0,
        },
    }


def get_intelligence_dashboard(task_metrics: dict) -> dict:
    """
    Admin-only Global News Intelligence Dashboard metrics including News Freshness
    (Current time - Article publication time), coverage, translation health, and Celery status.
    """
    now = datetime.now(timezone.utc)
    today_start = now - timedelta(hours=24)

    total_articles = GlobalNewsArticle.objects.count()
    articles_today = GlobalNewsArticle.objects.filter(published_at__gte=today_start).count()
    breaking_stories = GlobalNewsArticle.objects.filter(is_breaking=True).count()
    distinct_countries = list(
        GlobalNewsArticle.objects.exclude(country="GL").values_list("country", flat=True).distinct()
    )
    translated_langs = list(
        NewsTranslation.objects.filter(translation_status="completed")
        .values_list("language_code", flat=True)
        .distinct()
    )
    orig_langs = list(GlobalNewsArticle.objects.values_list("language", flat=True).distinct())
    available_languages = sorted(set(translated_langs) | set(orig_langs))

    recent_pubs = list(
        GlobalNewsArticle.objects.order_by("-published_at").values_list("published_at", flat=True)[:50]
    )
    if recent_pubs:
        ages_min = [max(0.0, (now - dt).total_seconds() / 60.0) for dt in recent_pubs]
        avg_freshness_min = round(sum(ages_min) / len(ages_min), 1)
        freshest_min = round(min(ages_min), 1)
    else:
        avg_freshness_min = 0.0
        freshest_min = 0.0

    ing_metrics = cache.get("nexus_ai_pulse:ingest_metrics") or {}
    celery_failures = sum(int(v.get("failure_count", 0)) for v in (task_metrics or {}).values())
    tr_metrics = get_translation_metrics()
    completed_art_count = NewsTranslation.objects.filter(translation_status="completed").values("article_id").distinct().count()

    one_hour_ago = now - timedelta(hours=1)
    fifteen_min_ago = now - timedelta(minutes=15)
    articles_ingested_last_hour = GlobalNewsArticle.objects.filter(ingested_at__gte=one_hour_ago).count()
    articles_published_last_hour = GlobalNewsArticle.objects.filter(published_at__gte=one_hour_ago).count()
    stories_within_15_min = GlobalNewsArticle.objects.filter(published_at__gte=fifteen_min_ago).count()

    dups = int(ing_metrics.get("duplicates_removed", 0))
    retained = int(ing_metrics.get("articles_retained", 0))
    dup_rate = round((dups / (dups + retained)) * 100, 1) if (dups + retained) > 0 else 0.0

    return {
        "total_articles": total_articles,
        "articles_today": articles_today,
        "articles_ingested_last_hour": articles_ingested_last_hour,
        "articles_published_last_hour": articles_published_last_hour,
        "stories_within_15_min": stories_within_15_min,
        "countries_covered": len(distinct_countries),
        "country_codes": sorted(distinct_countries),
        "supported_languages_count": len(LANGUAGES),
        "languages_available": available_languages,
        "languages_count": len(translated_langs),
        "translation_coverage_pct": round((completed_art_count / total_articles) * 100, 1) if total_articles else 0.0,
        "translation_queue_backlog": tr_metrics.get("pending_translations", 0),
        "breaking_stories_detected": breaking_stories,
        "duplicates_removed": dups,
        "duplicate_detection_rate_pct": dup_rate,
        "processing_latency_ms": ing_metrics.get("last_processing_latency_ms", 0.0),
        "last_successful_ingestion": ing_metrics.get("last_successful_ingestion"),
        "avg_freshness_minutes": avg_freshness_min,
        "freshest_article_minutes": freshest_min,
        "translation_metrics": tr_metrics,
        "providers": credential_manager.get_health_summary(),
        "provider_runs": ing_metrics.get("provider_runs", {}),
        "celery_task_failures": celery_failures,
        "celery_queues": ["breaking", "ingest", "briefing", "translation"],
        "task_metrics": task_metrics or {},
    }

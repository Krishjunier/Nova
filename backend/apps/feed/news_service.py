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
from django.db import transaction
from django.db.models import Count, Q
from django.utils.dateparse import parse_datetime

from zoneinfo import ZoneInfo

from .models import (
    GlobalNewsArticle,
    NewsArticleComment,
    NewsArticleLike,
    NewsArticleRepost,
    NewsArticleView,
    NewsCommentLike,
    NewsTranslation,
    NewsVideo,
    SavedNewsArticle,
    ScheduledBriefing,
    SportsMatchRecord,
    SportsStandingRecord,
    WeatherObservation,
)
from .news_metadata import (
    CATEGORIES,
    CATEGORY_BY_SLUG,
    COUNTRIES,
    COUNTRY_BY_CODE,
    EDITORIAL_LABELS,
    LANGUAGE_BY_CODE,
    LANGUAGES,
    REGIONS,
    SPORTS_COMPETITIONS,
    classify_category,
    classify_category_rich,
    classify_editorial_labels,
    detect_country_and_region,
)
from .news_providers import (
    _fetch_og_image,
    collect_all_providers,
    credential_manager,
    extract_description_from_url,
    fetch_sports_data,
    fetch_weather_data,
    fetch_youtube_publisher_videos,
    is_tracking_pixel_url,
    sanitize_text,
    validate_external_url,
    validate_image_url,
)

logger = logging.getLogger(__name__)

COMMON_FEED_CACHE_TTL = 60
NEWS_CACHE_VERSION_KEY = "nexus_ai_pulse:feed_version"
IMAGE_FAILURE_RETRY_TTL_SECONDS = int(os.environ.get("NEWS_IMAGE_FAILURE_TTL_SECONDS", 21600))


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


def _strip_markdown_noise(text: str) -> str:
    """Remove literal markdown asterisks/backticks from AI text."""
    return re.sub(r"[*_`]+", "", text or "").strip()


def _clamp_words(text: str, max_words: int = 50) -> str:
    """Keep summary concise (<= max_words) without cutting mid-word."""
    clean = _strip_markdown_noise(text)
    words = clean.split()
    if len(words) <= max_words:
        return clean
    truncated = " ".join(words[:max_words]).rstrip(",;:")
    return truncated + ("." if truncated.endswith(".") else "...")


_RAW_TIMESTAMP_RE = re.compile(r"^\d{8}T\d{6}Z?$")


def _is_valid_short_summary(text: str, headline: str = "") -> bool:
    """Return True if text is a genuine, readable summary (15-50 words, not a raw timestamp or headline duplicate)."""
    s = (text or "").strip()
    if not s or _RAW_TIMESTAMP_RE.match(s):
        return False
    if headline and s.lower() == headline.strip().lower():
        return False
    words = s.split()
    return 15 <= len(words) <= 50


def _is_valid_descriptive_paragraph(text: str, headline: str = "") -> bool:
    """Return True if text is a Dailyhunt-style journalistic description (35-75 words, target 40-60 words, no bullets)."""
    s = (text or "").strip()
    if not s or _RAW_TIMESTAMP_RE.match(s):
        return False
    if headline and s.lower() == headline.strip().lower():
        return False
    if re.search(r"^\s*[-•*]\s", s, re.M):
        return False
    words = s.split()
    return 35 <= len(words) <= 75


def _summarize_article(headline: str, summary_hint: str, source_name: str, source_url: str = "") -> str:
    """
    Generate a natural, journalistic Dailyhunt-style news description (target 40-60 words, max 75 words).
    Explains what happened, who/where/when, key details, and why it matters.
    Never invents facts outside the provided source text.
    """
    hint = sanitize_text(summary_hint, max_len=1100)
    if _RAW_TIMESTAMP_RE.match(hint):
        hint = ""
    if (not hint or len(hint.split()) < 40) and source_url:
        fetched_desc = extract_description_from_url(source_url)
        if fetched_desc and len(fetched_desc.split()) > len(hint.split()):
            hint = fetched_desc
    api_key = credential_manager.get_api_key("GEMINI_API_KEY")
    cooldown_until = cache.get(GEMINI_COOLDOWN_KEY)
    if api_key and hint and len(hint.split()) >= 12 and not (cooldown_until and time.time() < float(cooldown_until)):
        try:
            model = os.environ.get("GEMINI_MODEL", "gemini-flash-lite-latest")
            endpoint = (
                "https://generativelanguage.googleapis.com/v1beta/models/"
                f"{model}:generateContent?key={api_key}"
            )
            prompt = (
                "Write a natural, journalistic news description of 40 to 60 words (maximum 75 words) as a single "
                "readable paragraph based ONLY on the provided source facts. Explain what happened, who is involved, "
                "where it happened, key details/figures, and why it matters. Do NOT repeat the headline, do NOT use "
                "bullet points or AI-style intros, and NEVER invent facts.\n"
                f"Publisher: {source_name}\nHeadline: {headline}\nSource text: {hint}"
            )
            resp = requests.post(
                endpoint,
                json={"contents": [{"parts": [{"text": prompt}]}]},
                timeout=12,
            )
            if resp.status_code == 429:
                retry_after = int(resp.headers.get("Retry-After") or 60)
                cache.set(GEMINI_COOLDOWN_KEY, time.time() + retry_after, timeout=retry_after)
            elif resp.ok:
                text = (
                    resp.json()
                    .get("candidates", [{}])[0]
                    .get("content", {})
                    .get("parts", [{}])[0]
                    .get("text", "")
                )
                if text and text.strip():
                    return _clamp_words(sanitize_text(text.strip(), max_len=700), 75)
        except Exception:
            pass
    if hint and not _RAW_TIMESTAMP_RE.match(hint) and hint.lower() != headline.lower():
        return _clamp_words(hint, 70)
    return ""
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

        existing_by_url = GlobalNewsArticle.objects.filter(url_hash=url_hash).first()
        if existing_by_url:
            if not existing_by_url.image_url and item.get("image_url"):
                existing_by_url.image_url = item["image_url"][:950]
                existing_by_url.save(update_fields=["image_url", "updated_at"])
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
        cat_slug, cat_name, subcat, secondary_cats, cat_conf = classify_category_rich(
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
        nova_summary = _summarize_article(headline, item.get("summary_hint", ""), source_name, source_url=source_url)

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
            secondary_categories=secondary_cats,
            classification_confidence=cat_conf,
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

    blob = f" {article.headline} {article.nova_summary} {article.category} {article.country_name} {article.region} ".lower()
    article_hashtags = []
    for tag, default_cat, keywords in _NEWS_HASHTAG_RULES:
        if any(kw in blob for kw in keywords) or article.category.lower() == default_cat:
            if any(kw in blob for kw in keywords) or (tag in ("#Technology", "#GlobalEconomy", "#WorldPolitics", "#GlobalSports") and article.category.lower() == default_cat):
                article_hashtags.append(tag)
                if len(article_hashtags) >= 3:
                    break

    clean_summary = _clamp_words(display_summary, 75)
    if _RAW_TIMESTAMP_RE.match(clean_summary):
        clean_summary = ""
    summary_status = (
        "valid"
        if _is_valid_descriptive_paragraph(clean_summary, display_headline) or _is_valid_short_summary(clean_summary, display_headline)
        else ("condensed" if clean_summary else "unavailable")
    )
    description_status = (
        "valid"
        if _is_valid_descriptive_paragraph(clean_summary, display_headline)
        else ("short" if clean_summary else "unavailable")
    )

    clean_image_url = (article.image_url or "").strip()
    has_genuine_image = bool(
        clean_image_url
        and validate_external_url(clean_image_url)
        and not is_tracking_pixel_url(clean_image_url)
    )
    return {
        "id": str(article.id),
        "headline": display_headline,
        "nova_summary": clean_summary,
        "short_summary": _clamp_words(clean_summary, 25),
        "summary_status": summary_status,
        "description_status": description_status,
        "original_headline": article.headline,
        "original_summary": article.nova_summary,
        "original_language": article.language,
        "display_language": display_lang,
        "is_translated": is_translated,
        "translation_status": tr_status,
        "source_name": article.source_name,
        "source_url": article.source_url,
        "source_logo": article.source_logo,
        "image_url": clean_image_url if has_genuine_image else "",
        "has_genuine_image": has_genuine_image,
        "visual_type": "publisher" if has_genuine_image else "nova_placeholder",
        "provider": article.provider,
        "country": article.country,
        "country_name": article.country_name,
        "country_flag": country_meta.get("flag", "🌍"),
        "region": article.region,
        "category": article.category,
        "subcategory": article.subcategory,
        "secondary_categories": article.secondary_categories or [],
        "classification_confidence": article.classification_confidence,
        "topic": display_topic,
        "video_url": article.video_url or "",
        "video_embed_url": article.video_embed_url or "",
        "video_provider": article.video_provider or "",
        "video_duration": article.video_duration or "",
        "video_type": article.video_type or "",
        "has_video": bool(article.video_embed_url),
        "language": article.language,
        "labels": article.labels or [],
        "hashtags": article_hashtags,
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
    hashtag: str = "",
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
        f"{label}:{int(breaking)}:{int(trending)}:{hashtag}:{q}:{cursor}:{limit}"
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
            lang_filter = language.strip().lower()
            qs = qs.filter(
                Q(language__iexact=lang_filter)
                | Q(
                    translations__language_code__iexact=lang_filter,
                    translations__translation_status="completed",
                )
            ).distinct()
        if breaking:
            qs = qs.filter(is_breaking=True)
        if trending:
            qs = qs.filter(is_trending=True)
        if label:
            qs = qs.filter(labels__icontains=label.strip())
        if hashtag:
            tag_clean = hashtag.strip().lstrip("#").lower()
            tag_obj = next(
                (t for t in get_trending_news_hashtags(limit=30) if t["hashtag"].lstrip("#").lower() == tag_clean),
                None,
            )
            if tag_obj and tag_obj.get("related_article_ids"):
                qs = qs.filter(id__in=tag_obj["related_article_ids"])
            else:
                spaced = re.sub(r"(?<!^)([A-Z])", r" \1", hashtag.strip().lstrip("#")).strip()
                qs = qs.filter(
                    Q(headline__icontains=spaced)
                    | Q(nova_summary__icontains=spaced)
                    | Q(category__icontains=spaced)
                    | Q(country_name__icontains=spaced)
                )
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

    # Overlay live social counts & user-specific interaction state without mutating cached common dict
    if results:
        overlay_social_interactions(results, user=user)

    return {
        "results": results,
        "pagination": dict(cached["pagination"]),
        "display_language": target_lang or "en",
    }


def _get_blocked_user_ids(user) -> set[str]:
    """Return user IDs blocked by or blocking `user`."""
    if not user or not getattr(user, "is_authenticated", False):
        return set()
    try:
        from apps.accounts.models import Block
        blocked_by_me = set(
            str(uid) for uid in Block.objects.filter(blocker=user).values_list("blocked_id", flat=True)
        )
        blocking_me = set(
            str(uid) for uid in Block.objects.filter(blocked=user).values_list("blocker_id", flat=True)
        )
        return blocked_by_me | blocking_me
    except Exception:
        return set()


def _safe_notify(recipient, sender, notification_type: str, title: str, content: str, link: str, idempotency_key: str):
    """Dispatch notification via existing NOVA notification service, respecting preferences and never notifying self."""
    if not recipient or not sender or str(recipient.id) == str(sender.id):
        return None
    try:
        from apps.notifications.services import create_notification
        return create_notification(
            recipient=recipient,
            sender=sender,
            notification_type=notification_type,
            title=title[:255],
            content=content[:500],
            link=link[:255],
            idempotency_key=idempotency_key,
        )
    except Exception as exc:
        logger.debug("Notification dispatch skipped/failed (%s): %s", notification_type, exc)
        return None


def overlay_social_interactions(items: list[dict], user=None) -> list[dict]:
    """Attach live like/comment/repost counts and per-user boolean flags in bulk."""
    if not items:
        return items
    art_ids = [item["id"] for item in items]
    like_counts = {
        str(r["article_id"]): r["c"]
        for r in NewsArticleLike.objects.filter(article_id__in=art_ids)
        .values("article_id")
        .annotate(c=Count("id"))
    }
    repost_counts = {
        str(r["article_id"]): r["c"]
        for r in NewsArticleRepost.objects.filter(article_id__in=art_ids)
        .values("article_id")
        .annotate(c=Count("id"))
    }
    comment_counts = {
        str(r["article_id"]): r["c"]
        for r in NewsArticleComment.objects.filter(
            article_id__in=art_ids, is_deleted=False, is_moderated=False
        )
        .values("article_id")
        .annotate(c=Count("id"))
    }

    liked_ids: set[str] = set()
    reposted_ids: set[str] = set()
    saved_ids: set[str] = set()
    if user and getattr(user, "is_authenticated", False):
        liked_ids = {
            str(aid)
            for aid in NewsArticleLike.objects.filter(user=user, article_id__in=art_ids).values_list("article_id", flat=True)
        }
        reposted_ids = {
            str(aid)
            for aid in NewsArticleRepost.objects.filter(user=user, article_id__in=art_ids).values_list("article_id", flat=True)
        }
        saved_ids = {
            str(aid)
            for aid in SavedNewsArticle.objects.filter(user=user, article_id__in=art_ids).values_list("article_id", flat=True)
        }

    for item in items:
        aid = item["id"]
        item["like_count"] = like_counts.get(aid, 0)
        item["repost_count"] = repost_counts.get(aid, 0)
        item["comment_count"] = comment_counts.get(aid, 0)
        item["is_liked"] = aid in liked_ids
        item["is_reposted"] = aid in reposted_ids
        if user and getattr(user, "is_authenticated", False):
            item["is_bookmarked"] = aid in saved_ids
    return items


def _broadcast_pulse_event(article_id: str, event_type: str, data: dict):
    """Broadcast real-time discussion/interaction update over Django Channels (best-effort)."""
    try:
        from asgiref.sync import async_to_sync
        from channels.layers import get_channel_layer

        channel_layer = get_channel_layer()
        if channel_layer is not None:
            async_to_sync(channel_layer.group_send)(
                f"pulse_article_{article_id}",
                {
                    "type": "pulse_event",
                    "payload": {"type": event_type, **data},
                },
            )
    except Exception:
        pass


def record_article_view(article: GlobalNewsArticle, user=None, client_ip: str = "") -> None:
    """Record a deduplicated article impression (refreshing does not inflate view counts)."""
    try:
        if user and getattr(user, "is_authenticated", False):
            v_key = f"user:{user.id}"
            NewsArticleView.objects.get_or_create(article=article, viewer_key=v_key, defaults={"user": user})
        else:
            ip_hash = hashlib.sha256((client_ip or "anon").encode("utf-8")).hexdigest()[:24]
            v_key = f"anon:{ip_hash}"
            NewsArticleView.objects.get_or_create(article=article, viewer_key=v_key)
    except Exception:
        pass


def get_article_interactions(article: GlobalNewsArticle, user=None) -> dict:
    """Return social interaction & engagement analytics for a single article."""
    aid = str(article.id)
    is_auth = bool(user and getattr(user, "is_authenticated", False))
    like_count = NewsArticleLike.objects.filter(article=article).count()
    repost_count = NewsArticleRepost.objects.filter(article=article).count()
    comment_count = NewsArticleComment.objects.filter(
        article=article, is_deleted=False, is_moderated=False
    ).count()
    bookmark_count = SavedNewsArticle.objects.filter(article=article).count()
    view_count = NewsArticleView.objects.filter(article=article).count()
    engagements = like_count + repost_count + comment_count + bookmark_count
    engagement_rate_pct = round((engagements / view_count) * 100, 1) if view_count > 0 else 0.0
    return {
        "article_id": aid,
        "view_count": view_count,
        "unique_readers": view_count,
        "like_count": like_count,
        "repost_count": repost_count,
        "comment_count": comment_count,
        "bookmark_count": bookmark_count,
        "engagement_rate_pct": engagement_rate_pct,
        "is_liked": NewsArticleLike.objects.filter(user=user, article=article).exists() if is_auth else False,
        "is_reposted": NewsArticleRepost.objects.filter(user=user, article=article).exists() if is_auth else False,
        "is_bookmarked": SavedNewsArticle.objects.filter(user=user, article=article).exists() if is_auth else False,
    }


def get_article_detail(article_id: str, lang: str = "en", user=None, client_ip: str = "") -> dict:
    """Return full article detail (with translation), deduplicated view recording, interactions, and 1.8 intelligence."""
    article = GlobalNewsArticle.objects.get(id=article_id)
    record_article_view(article, user=user, client_ip=client_ip)
    target_lang = (lang or "").strip().lower()
    if not target_lang and user and getattr(user, "is_authenticated", False):
        target_lang = (getattr(user, "preferred_language", "en") or "en").strip().lower()

    tr_map = {}
    if target_lang and target_lang not in ("original", "all"):
        tr_map = get_or_create_translations([article], target_lang, allow_remote=True, max_remote_batch=1)

    serialized = serialize_article(article, translation=tr_map.get(str(article.id)), requested_lang=target_lang or "en")
    overlay_social_interactions([serialized], user=user)
    intelligence = get_related_coverage(str(article.id), lang=target_lang or "en")
    interactions = get_article_interactions(article, user=user)
    return {
        "article": serialized,
        "interactions": interactions,
        "intelligence": intelligence,
    }


@transaction.atomic
def toggle_article_like(article: GlobalNewsArticle, user, force_state: bool | None = None) -> dict:
    """Atomically like or unlike an article without duplicates."""
    existing = NewsArticleLike.objects.filter(user=user, article=article).first()
    if force_state is False:
        if existing:
            existing.delete()
        liked = False
    elif force_state is True:
        if not existing:
            NewsArticleLike.objects.get_or_create(user=user, article=article)
        liked = True
    else:
        if existing:
            existing.delete()
            liked = False
        else:
            NewsArticleLike.objects.get_or_create(user=user, article=article)
            liked = True
    payload = get_article_interactions(article, user=user) | {"liked": liked}
    _broadcast_pulse_event(str(article.id), "article_like_updated", {"like_count": payload["like_count"]})
    return payload


@transaction.atomic
def toggle_article_repost(article: GlobalNewsArticle, user, force_state: bool | None = None) -> dict:
    """Atomically repost or unrepost an article with publisher attribution preserved."""
    existing = NewsArticleRepost.objects.filter(user=user, article=article).first()
    if force_state is False:
        if existing:
            existing.delete()
        reposted = False
    elif force_state is True:
        if not existing:
            NewsArticleRepost.objects.get_or_create(user=user, article=article)
        reposted = True
    else:
        if existing:
            existing.delete()
            reposted = False
        else:
            NewsArticleRepost.objects.get_or_create(user=user, article=article)
            reposted = True
    payload = get_article_interactions(article, user=user) | {"reposted": reposted}
    _broadcast_pulse_event(str(article.id), "article_repost_updated", {"repost_count": payload["repost_count"]})
    return payload


def _serialize_comment_author(author) -> dict:
    avatar_url = None
    if getattr(author, "avatar", None):
        try:
            avatar_url = author.avatar.url
        except Exception:
            avatar_url = None
    return {
        "id": str(author.id),
        "username": author.username,
        "display_name": getattr(author, "display_name", "") or author.username,
        "avatar": avatar_url,
        "is_verified": bool(getattr(author, "is_verified", False)),
    }


def serialize_comment(
    comment: NewsArticleComment,
    *,
    user=None,
    like_count: int = 0,
    reply_count: int = 0,
    is_liked: bool = False,
    replies: list[dict] | None = None,
) -> dict:
    is_auth = bool(user and getattr(user, "is_authenticated", False))
    return {
        "id": str(comment.id),
        "article_id": str(comment.article_id),
        "parent_id": str(comment.parent_id) if comment.parent_id else None,
        "content": comment.content,
        "author": _serialize_comment_author(comment.user),
        "like_count": like_count,
        "reply_count": reply_count,
        "is_liked": is_liked,
        "is_owner": is_auth and str(comment.user_id) == str(user.id),
        "created_at": comment.created_at.isoformat(),
        "updated_at": comment.updated_at.isoformat(),
        "replies": replies if replies is not None else [],
    }


def list_article_comments(
    article: GlobalNewsArticle,
    cursor: str = "",
    limit: int = 20,
    sort: str = "latest",
    user=None,
) -> dict:
    """
    Return top-level comments with 1-level threaded replies, excluding blocked/moderated.
    Supports sort: latest (cursor-paginated), top (balanced recency + engagement), most_liked, following, replies.
    """
    limit = max(1, min(int(limit or 20), 50))
    sort_mode = (sort or "latest").strip().lower()
    blocked_ids = _get_blocked_user_ids(user)

    qs = (
        NewsArticleComment.objects.filter(
            article=article,
            parent__isnull=True,
            is_deleted=False,
            is_moderated=False,
        )
        .select_related("user")
    )
    if blocked_ids:
        qs = qs.exclude(user_id__in=blocked_ids)

    if sort_mode == "following":
        if user and getattr(user, "is_authenticated", False):
            from apps.accounts.models import Follow
            following_ids = list(Follow.objects.filter(follower=user).values_list("following_id", flat=True))
            qs = qs.filter(user_id__in=following_ids)
        else:
            qs = qs.none()

    if sort_mode == "most_liked":
        qs = qs.annotate(like_cnt=Count("likes", distinct=True)).order_by("-like_cnt", "-created_at", "-id")
        items = list(qs[: limit + 1])
        has_next = False
        page_comments = items[:limit]
        next_cursor = None
    elif sort_mode == "replies":
        qs = (
            qs.annotate(
                reply_cnt=Count(
                    "replies",
                    filter=Q(replies__is_deleted=False, replies__is_moderated=False),
                    distinct=True,
                )
            )
            .filter(reply_cnt__gt=0)
            .order_by("-reply_cnt", "-created_at", "-id")
        )
        items = list(qs[: limit + 1])
        has_next = False
        page_comments = items[:limit]
        next_cursor = None
    elif sort_mode == "top":
        # Balanced score: engagement + recency decay so new perspectives aren't buried
        candidates = list(
            qs.annotate(
                like_cnt=Count("likes", distinct=True),
                reply_cnt=Count(
                    "replies",
                    filter=Q(replies__is_deleted=False, replies__is_moderated=False),
                    distinct=True,
                ),
            ).order_by("-created_at")[:100]
        )
        now = datetime.now(timezone.utc)
        def _top_score(c):
            age_hours = max(0.5, (now - c.created_at).total_seconds() / 3600.0)
            return ((c.like_cnt * 2.0) + (c.reply_cnt * 3.0) + 1.0) / ((age_hours + 2.0) ** 0.75)

        candidates.sort(key=_top_score, reverse=True)
        page_comments = candidates[:limit]
        has_next = False
        next_cursor = None
    else:
        qs = qs.order_by("-created_at", "-id")
        decoded = decode_cursor(cursor)
        if decoded:
            c_dt, c_id = decoded
            qs = qs.filter(Q(created_at__lt=c_dt) | Q(created_at=c_dt, id__lt=c_id))

        items = list(qs[: limit + 1])
        has_next = len(items) > limit
        page_comments = items[:limit]
        next_cursor = (
            encode_cursor(page_comments[-1].created_at, str(page_comments[-1].id))
            if has_next and page_comments
            else None
        )

    comment_ids = [c.id for c in page_comments]
    replies_qs = (
        NewsArticleComment.objects.filter(
            parent_id__in=comment_ids,
            is_deleted=False,
            is_moderated=False,
        )
        .select_related("user")
        .order_by("created_at", "id")
    )
    if blocked_ids:
        replies_qs = replies_qs.exclude(user_id__in=blocked_ids)
    all_replies = list(replies_qs)

    all_ids = comment_ids + [r.id for r in all_replies]
    like_counts = {
        str(r["comment_id"]): r["c"]
        for r in NewsCommentLike.objects.filter(comment_id__in=all_ids)
        .values("comment_id")
        .annotate(c=Count("id"))
    }
    liked_ids: set[str] = set()
    if user and getattr(user, "is_authenticated", False) and all_ids:
        liked_ids = {
            str(cid)
            for cid in NewsCommentLike.objects.filter(user=user, comment_id__in=all_ids).values_list("comment_id", flat=True)
        }

    replies_by_parent: dict[str, list[dict]] = {}
    for rep in all_replies:
        rid = str(rep.id)
        replies_by_parent.setdefault(str(rep.parent_id), []).append(
            serialize_comment(
                rep,
                user=user,
                like_count=like_counts.get(rid, 0),
                reply_count=0,
                is_liked=rid in liked_ids,
                replies=[],
            )
        )

    results = []
    for c in page_comments:
        cid = str(c.id)
        rep_list = replies_by_parent.get(cid, [])
        results.append(
            serialize_comment(
                c,
                user=user,
                like_count=like_counts.get(cid, 0),
                reply_count=len(rep_list),
                is_liked=cid in liked_ids,
                replies=rep_list,
            )
        )

    return {
        "results": results,
        "total_comments": NewsArticleComment.objects.filter(
            article=article, is_deleted=False, is_moderated=False
        ).exclude(user_id__in=blocked_ids).count()
        if blocked_ids
        else NewsArticleComment.objects.filter(article=article, is_deleted=False, is_moderated=False).count(),
        "pagination": {
            "limit": limit,
            "next_cursor": next_cursor,
            "has_next": has_next,
        },
    }


def _dispatch_comment_mentions(comment: NewsArticleComment, author, clean_text: str, article: GlobalNewsArticle, exclude_ids: set[str]):
    """Detect @username mentions, respect Block rules, and dispatch mention notifications."""
    usernames = {m.lower() for m in re.findall(r"@([A-Za-z0-9_.-]{2,32})", clean_text)}
    if not usernames:
        return
    try:
        from django.contrib.auth import get_user_model
        User = get_user_model()
        blocked_ids = _get_blocked_user_ids(author)
        for uname in usernames:
            target = User.objects.filter(username__iexact=uname, is_active=True).first()
            if not target:
                continue
            tid = str(target.id)
            if tid == str(author.id) or tid in exclude_ids or tid in blocked_ids:
                continue
            _safe_notify(
                recipient=target,
                sender=author,
                notification_type="mention",
                title=f"{author.username} mentioned you in a discussion",
                content=clean_text[:200],
                link=f"/pulse/article/{article.id}",
                idempotency_key=f"news_mention:{comment.id}:{tid}",
            )
    except Exception:
        pass


@transaction.atomic
def create_article_comment(article: GlobalNewsArticle, user, content: str, parent_id: str | None = None) -> dict:
    """
    Create a validated, XSS-safe comment or 1-level threaded reply with rate-limiting,
    duplicate/spam detection, @username mentions, notifications, and WebSocket broadcast.
    """
    clean = sanitize_text(content or "", max_len=1000)
    if not clean:
        raise ValueError("Comment cannot be empty.")

    from apps.moderation.safety import FLAGGED_KEYWORDS, _is_near_duplicate, _normalize_text

    now = datetime.now(timezone.utc)
    recent_user_comments = list(
        NewsArticleComment.objects.filter(
            article=article,
            user=user,
            is_deleted=False,
            created_at__gte=now - timedelta(minutes=5),
        ).order_by("-created_at")[:10]
    )
    in_last_min = sum(1 for c in recent_user_comments if c.created_at >= now - timedelta(seconds=60))
    if in_last_min >= 5:
        raise ValueError("You are commenting too fast. Please wait a moment.")

    norm_new = _normalize_text(clean)
    for prev in recent_user_comments:
        if _normalize_text(prev.content) == norm_new or _is_near_duplicate(prev.content, clean):
            raise ValueError("Duplicate comment detected.")

    is_spam = any(kw in clean.lower() for kw in FLAGGED_KEYWORDS)

    parent = None
    if parent_id:
        parent = NewsArticleComment.objects.filter(
            id=parent_id, article=article, is_deleted=False, is_moderated=False
        ).select_related("user").first()
        if not parent:
            raise ValueError("Parent comment not found.")
        # Limit nesting depth to 1 level: replying to a reply attaches to its root parent
        if parent.parent_id:
            parent = NewsArticleComment.objects.filter(
                id=parent.parent_id, article=article, is_deleted=False, is_moderated=False
            ).select_related("user").first() or parent

        blocked_ids = _get_blocked_user_ids(user)
        if str(parent.user_id) in blocked_ids:
            raise PermissionError("Cannot reply to this user.")

    comment = NewsArticleComment.objects.create(
        article=article,
        user=user,
        parent=parent,
        content=clean,
        is_moderated=is_spam,
    )

    if is_spam:
        report_article_comment(comment, user, reason="spam", details="Auto-flagged by NOVA comment safety")
        raise ValueError("Comment was flagged for moderation review.")

    notified_ids: set[str] = set()
    if parent and str(parent.user_id) != str(user.id):
        _safe_notify(
            recipient=parent.user,
            sender=user,
            notification_type="reply",
            title=f"{user.username} replied to your comment",
            content=clean[:200],
            link=f"/pulse/article/{article.id}",
            idempotency_key=f"news_reply:{comment.id}",
        )
        notified_ids.add(str(parent.user_id))

    _dispatch_comment_mentions(comment, user, clean, article, notified_ids)

    serialized = serialize_comment(comment, user=user, like_count=0, reply_count=0, is_liked=False, replies=[])
    total_comments = NewsArticleComment.objects.filter(
        article=article, is_deleted=False, is_moderated=False
    ).count()
    _broadcast_pulse_event(
        str(article.id),
        "comment_created",
        {"comment": serialized, "comment_count": total_comments},
    )
    return serialized


@transaction.atomic
def update_article_comment(comment: NewsArticleComment, user, content: str) -> dict:
    """Owner-only comment update."""
    if str(comment.user_id) != str(user.id):
        raise PermissionError("You can only edit your own comments.")
    if comment.is_deleted or comment.is_moderated:
        raise ValueError("Comment is no longer editable.")
    clean = sanitize_text(content or "", max_len=1000)
    if not clean:
        raise ValueError("Comment cannot be empty.")
    comment.content = clean
    comment.save(update_fields=["content", "updated_at"])
    serialized = serialize_comment(
        comment,
        user=user,
        like_count=NewsCommentLike.objects.filter(comment=comment).count(),
        reply_count=NewsArticleComment.objects.filter(parent=comment, is_deleted=False, is_moderated=False).count(),
        is_liked=NewsCommentLike.objects.filter(user=user, comment=comment).exists(),
    )
    _broadcast_pulse_event(str(comment.article_id), "comment_updated", {"comment": serialized})
    return serialized


@transaction.atomic
def delete_article_comment(comment: NewsArticleComment, user) -> dict:
    """Owner-only soft-delete of a comment and any nested replies."""
    if str(comment.user_id) != str(user.id):
        raise PermissionError("You can only delete your own comments.")
    comment.is_deleted = True
    comment.save(update_fields=["is_deleted", "updated_at"])
    NewsArticleComment.objects.filter(parent=comment, is_deleted=False).update(is_deleted=True)
    total_comments = NewsArticleComment.objects.filter(
        article=comment.article, is_deleted=False, is_moderated=False
    ).count()
    _broadcast_pulse_event(
        str(comment.article_id),
        "comment_deleted",
        {"comment_id": str(comment.id), "comment_count": total_comments},
    )
    return {"deleted": True, "comment_id": str(comment.id), "comment_count": total_comments}


@transaction.atomic
def toggle_comment_like(comment: NewsArticleComment, user) -> dict:
    """Atomically like/unlike a comment and notify owner if enabled."""
    if comment.is_deleted or comment.is_moderated:
        raise ValueError("Comment not found.")
    existing = NewsCommentLike.objects.filter(user=user, comment=comment).first()
    if existing:
        existing.delete()
        liked = False
    else:
        NewsCommentLike.objects.get_or_create(user=user, comment=comment)
        liked = True
        _safe_notify(
            recipient=comment.user,
            sender=user,
            notification_type="like",
            title=f"{user.username} liked your comment",
            content=comment.content[:200],
            link=f"/pulse/article/{comment.article_id}",
            idempotency_key=f"news_comment_like:{comment.id}:{user.id}",
        )
    like_count = NewsCommentLike.objects.filter(comment=comment).count()
    _broadcast_pulse_event(
        str(comment.article_id),
        "comment_like_updated",
        {"comment_id": str(comment.id), "like_count": like_count},
    )
    return {
        "comment_id": str(comment.id),
        "liked": liked,
        "like_count": like_count,
    }


def get_discussion_summary(article_id: str) -> dict:
    """
    Generate an honest AI/analytical summary of actual user comments on an article.
    Never fabricates engagement numbers; labels output strictly as a summary of user opinions.
    """
    comments = list(
        NewsArticleComment.objects.filter(
            article_id=article_id,
            is_deleted=False,
            is_moderated=False,
        )
        .order_by("-created_at")[:200]
    )
    sample_size = len(comments)
    participants = len({str(c.user_id) for c in comments})
    if sample_size == 0:
        return {
            "article_id": str(article_id),
            "participant_count": 0,
            "comment_sample_size": 0,
            "themes": [],
            "summary": "No discussion comments yet.",
            "disclaimer": "AI-generated summary of user opinions — not public consensus or verified facts.",
        }

    theme_buckets = [
        ("Economic Impact", ("economy", "market", "price", "cost", "tax", "trade", "business", "inflation", "jobs")),
        ("Figures & Verification", ("source", "data", "number", "figure", "verify", "proof", "claim", "question", "accurate")),
        ("Political & Policy", ("government", "policy", "law", "election", "court", "senate", "minister", "regulation", "rights")),
        ("Technology & Society", ("ai", "tech", "software", "cyber", "privacy", "safety", "platform", "digital")),
    ]
    counts: dict[str, int] = {name: 0 for name, _ in theme_buckets}
    other_count = 0
    for c in comments:
        low = c.content.lower()
        matched = False
        for name, kws in theme_buckets:
            if any(k in low for k in kws):
                counts[name] += 1
                matched = True
                break
        if not matched:
            other_count += 1

    themes = []
    for name, _ in theme_buckets:
        if counts[name] > 0:
            themes.append({
                "theme": name,
                "count": counts[name],
                "share_pct": round((counts[name] / sample_size) * 100, 1),
            })
    if other_count > 0:
        themes.append({
            "theme": "General Perspectives",
            "count": other_count,
            "share_pct": round((other_count / sample_size) * 100, 1),
        })
    themes.sort(key=lambda x: -x["count"])

    top_str = "; ".join(f"{t['share_pct']}% focused on {t['theme'].lower()}" for t in themes[:3])
    summary = f"{participants} participant{'s' if participants != 1 else ''} ({sample_size} comment{'s' if sample_size != 1 else ''} analyzed): {top_str}."
    return {
        "article_id": str(article_id),
        "participant_count": participants,
        "comment_sample_size": sample_size,
        "themes": themes,
        "summary": summary,
        "disclaimer": "AI-generated summary of user opinions — not public consensus or verified facts.",
    }


@transaction.atomic
def report_article_comment(comment: NewsArticleComment, user, reason: str, details: str = "") -> dict:
    """Integrate comment reporting with NOVA's existing moderation Report model."""
    from apps.moderation.models import Report
    valid_reasons = {r[0] for r in Report.REASON_CHOICES}
    clean_reason = reason if reason in valid_reasons else "other"
    clean_details = sanitize_text(details or "", max_len=1000)
    report = Report.objects.create(
        reporter=user,
        reported_user=comment.user,
        message_id=f"news_comment:{comment.id}",
        reason=clean_reason,
        details=clean_details,
    )
    return {"report_id": str(report.id), "status": report.status}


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


def _synthesize_digest_via_gemini(developments: list[dict], target_lang: str = "en") -> list[dict] | None:
    """
    Generate 5-8 Dailyhunt-style short highlights (15-25 words each) as structured JSON
    from clustered article developments, respecting quota cooldowns and token budgets.
    """
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    cooldown_until = cache.get(GEMINI_COOLDOWN_KEY)
    if not api_key or (cooldown_until and time.time() < float(cooldown_until)) or not developments:
        return None

    context_lines = []
    for i, dev in enumerate(developments[:8], 1):
        pubs = ", ".join(p["source_name"] for p in dev.get("publishers", [])[:3])
        context_lines.append(
            f"{i}. id={dev['lead_article_id']} | country={dev.get('country_name') or 'Global'} | "
            f"category={dev['category_name']} | source={pubs} | title={dev['title']} | detail={dev['explanation']}"
        )

    lang_name = LANGUAGE_BY_CODE.get(target_lang, {}).get("name", "English")
    prompt = (
        f"You are NOVA AI Pulse, a concise Dailyhunt-style news editor. For each numbered development below, "
        f"write a short, plain-language news highlight in {lang_name} (strictly 15 to 25 words, single sentence, "
        f"no markdown asterisks or bullet symbols, never combine unrelated stories, never invent facts). "
        f'Return ONLY valid JSON array of objects: [{{"id":"<id>","highlight":"<15-25 words>"}}]\n\n'
        + "\n".join(context_lines)
    )
    try:
        model_name = os.environ.get("GEMINI_NEWS_MODEL", "gemini-flash-lite-latest")
        resp = requests.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent",
            params={"key": api_key},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json"},
            },
            timeout=15,
        )
        if resp.status_code == 429:
            retry_after = int(resp.headers.get("Retry-After") or 60)
            cache.set(GEMINI_COOLDOWN_KEY, time.time() + retry_after, timeout=retry_after)
            credential_manager.record_status("gemini", "rate_limited", f"HTTP 429 cooldown {retry_after}s")
            return None
        if resp.status_code != 200:
            return None
        raw = resp.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
        raw = re.sub(r"^```(?:json)?|```$", "", raw, flags=re.M).strip()
        parsed = json.loads(raw)
        if not isinstance(parsed, list):
            return None
        by_id = {d["lead_article_id"]: d for d in developments}
        items: list[dict] = []
        for entry in parsed:
            if not isinstance(entry, dict):
                continue
            aid = str(entry.get("id", ""))
            hl = _clamp_words(sanitize_text(entry.get("highlight", ""), max_len=240), 25)
            dev = by_id.get(aid)
            if dev and hl:
                items.append({
                    "article_id": aid,
                    "flag": dev.get("country_flag", "🌍"),
                    "label": dev.get("country_name") if dev.get("country") not in ("", "GL") else dev["category_name"],
                    "highlight": hl,
                    "category": dev["category_name"],
                    "source_name": dev["publishers"][0]["source_name"] if dev.get("publishers") else "Global Wire",
                    "source_url": dev["publishers"][0]["source_url"] if dev.get("publishers") else "",
                    "published_at": dev["published_at"],
                })
        return items if items else None
    except Exception:
        return None


_NEWS_HASHTAG_RULES: list[tuple[str, str, tuple[str, ...]]] = [
    ("#ArtificialIntelligence", "ai", ("artificial intelligence", "ai ", "llm", "openai", "gemini", "nvidia", "neural", "robotics", "generative")),
    ("#Technology", "technology", ("tech", "software", "chip", "semiconductor", "apple", "google", "microsoft", "cloud", "quantum")),
    ("#CyberSecurity", "technology", ("cyber", "hack", "ransomware", "breach", "malware", "security", "dwp")),
    ("#GlobalEconomy", "finance", ("economy", "inflation", "market", "stock", "trade", "tariff", "bank", "gdp", "rate", "fed", "investor")),
    ("#WorldPolitics", "politics", ("election", "parliament", "senate", "president", "minister", "government", "supreme court", "congress", "diplomatic")),
    ("#SpaceExploration", "science", ("nasa", "space", "orbit", "satellite", "moon", "mars", "rocket", "astronomy")),
    ("#ClimateChange", "environment", ("climate", "carbon", "emissions", "renewable", "solar", "wildfire", "flood", "hurricane", "storm")),
    ("#HealthResearch", "health", ("health", "medical", "hospital", "vaccine", "disease", "who", "cancer", "clinical", "drug")),
    ("#MiddleEast", "world", ("gaza", "israel", "iran", "lebanon", "syria", "qatar", "saudi", "uae", "yemen", "middle east")),
    ("#Europe", "world", ("europe", "uk", "britain", "ukraine", "germany", "france", "eu ", "nato", "london", "berlin", "paris")),
    ("#AsiaPacific", "world", ("china", "india", "japan", "korea", "taiwan", "pakistan", "australia", "asia")),
    ("#NorthAmerica", "world", ("u.s.", "united states", "washington", "white house", "canada", "mexico", "california", "new york")),
    ("#GlobalSports", "sports", ("football", "soccer", "la liga", "barcelona", "mlb", "nba", "olympics", "fifa", "f1", "cricket")),
    ("#Energy", "environment", ("oil", "gas", "energy", "nuclear", "grid", "power", "opec")),
    ("#DefenceSecurity", "defence", ("military", "defence", "defense", "missile", "ceasefire", "troops", "navy", "army")),
]


def get_trending_news_hashtags(limit: int = 12, category: str = "", country: str = "") -> list[dict]:
    """
    Dynamically generate and rank news-specific trending hashtags from ingested GlobalNewsArticle rows.
    Formula:
      trend_score = (article_count * 2.0 + publisher_count * 3.0 + cluster_count * 2.5 + recent_24h * 1.5)
                    / ((avg_age_hours + 2.0) ** 0.5)
    """
    now = datetime.now(timezone.utc)
    qs = GlobalNewsArticle.objects.all()
    if category and category.lower() != "all":
        qs = qs.filter(category__iexact=category.strip())
    if country and country.lower() != "all":
        qs = qs.filter(country__iexact=country.strip())
    articles = list(qs.order_by("-published_at")[:250])
    if not articles:
        return []

    day_ago = now - timedelta(hours=24)
    scored: list[dict] = []

    for tag, default_cat, keywords in _NEWS_HASHTAG_RULES:
        matched: list[GlobalNewsArticle] = []
        for art in articles:
            blob = f" {art.headline} {art.nova_summary} {art.category} {art.country_name} {art.region} ".lower()
            if any(kw in blob for kw in keywords) or art.category.lower() == default_cat:
                # Only match by category directly for broad category tags when keyword or category aligns
                if any(kw in blob for kw in keywords) or (tag in ("#Technology", "#GlobalEconomy", "#WorldPolitics", "#GlobalSports") and art.category.lower() == default_cat):
                    matched.append(art)
        if not matched:
            continue
        pubs = {a.source_name for a in matched}
        clusters = {a.cluster_id for a in matched}
        recent_24h = sum(1 for a in matched if a.published_at >= day_ago)
        avg_age_h = sum(max(0.25, (now - a.published_at).total_seconds() / 3600.0) for a in matched) / len(matched)
        trend_score = round(
            (len(matched) * 2.0 + len(pubs) * 3.0 + len(clusters) * 2.5 + recent_24h * 1.5)
            / ((avg_age_h + 2.0) ** 0.5),
            2,
        )
        regions = sorted({a.region for a in matched if a.region and a.region != "Global"})
        scored.append({
            "hashtag": tag,
            "article_count": len(matched),
            "publisher_count": len(pubs),
            "cluster_count": len(clusters),
            "recent_24h_count": recent_24h,
            "trend_score": trend_score,
            "trend_indicator": "surging" if recent_24h >= 3 and trend_score >= 12 else "rising" if recent_24h >= 1 else "active",
            "category": CATEGORY_BY_SLUG.get(default_cat, {}).get("name", default_cat.title()),
            "region": regions[0] if regions else "Global",
            "related_article_ids": [str(a.id) for a in matched],
        })

    scored.sort(key=lambda x: (-x["trend_score"], -x["article_count"]))
    return scored[: max(1, min(int(limit or 12), 20))]


def get_global_news_overview(
    *,
    category: str = "",
    country: str = "",
    language: str = "",
    lang: str = "en",
    force_refresh: bool = False,
) -> dict:
    """
    Build and cache the common Global News Overview for /pulse:
    - Executive AI / grounded summary across clustered global news
    - 5-10 Key Global Developments (deduplicated by cluster_id)
    - Regional Highlights (only for regions with real supporting articles)
    - Breaking News Overview
    - Real DB statistics & Trending News Hashtags
    """
    target_lang = (lang or "en").strip().lower()
    cache_ver = _get_cache_version()
    cache_key = (
        f"nexus_ai_pulse:overview:v{cache_ver}:"
        f"{category or 'all'}:{country or 'all'}:{language or 'all'}:{target_lang}"
    )
    if not force_refresh:
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

    now = datetime.now(timezone.utc)
    day_ago = now - timedelta(hours=24)

    qs = GlobalNewsArticle.objects.all()
    if category and category.lower() != "all":
        qs = qs.filter(category__iexact=category.strip())
    if country and country.lower() != "all":
        qs = qs.filter(country__iexact=country.strip())
    if language and language.lower() != "all":
        lang_f = language.strip().lower()
        qs = qs.filter(
            Q(language__iexact=lang_f)
            | Q(translations__language_code__iexact=lang_f, translations__translation_status="completed")
        ).distinct()

    all_articles = list(qs.order_by("-importance_score", "-published_at")[:250])
    total_articles = len(all_articles)
    articles_today = sum(1 for a in all_articles if a.published_at >= day_ago)
    countries_repr = sorted({a.country for a in all_articles if a.country and a.country != "GL"})
    publishers_repr = sorted({a.source_name for a in all_articles if a.source_name})
    categories_repr = sorted({a.category for a in all_articles if a.category})
    breaking_arts = [a for a in all_articles if a.is_breaking]

    statistics = {
        "total_articles": total_articles,
        "articles_today": articles_today,
        "countries_represented": len(countries_repr),
        "publishers_represented": len(publishers_repr),
        "categories_represented": len(categories_repr),
        "breaking_stories": len(breaking_arts),
    }

    # Group by cluster_id so the same event across multiple publishers is not duplicated
    clusters: dict[str, list[GlobalNewsArticle]] = {}
    for art in all_articles:
        clusters.setdefault(art.cluster_id, []).append(art)

    ranked_clusters = sorted(
        clusters.values(),
        key=lambda grp: (
            max(a.corroboration_count for a in grp),
            max(a.importance_score for a in grp),
            max(a.published_at for a in grp),
        ),
        reverse=True,
    )

    key_developments: list[dict] = []
    supporting_articles: list[dict] = []
    for grp in ranked_clusters[:8]:
        grp_sorted = sorted(grp, key=lambda a: (a.importance_score, a.published_at), reverse=True)
        lead = grp_sorted[0]
        pubs = []
        seen_p = set()
        for a in grp_sorted:
            if a.source_name not in seen_p:
                seen_p.add(a.source_name)
                pubs.append({"source_name": a.source_name, "source_url": a.source_url, "article_id": str(a.id)})
        dev_countries = sorted({a.country_name for a in grp_sorted if a.country and a.country != "GL"})
        dev_regions = sorted({a.region for a in grp_sorted if a.region and a.region != "Global"})
        cat_name = CATEGORY_BY_SLUG.get(lead.category, {}).get("name", lead.category.title())
        key_developments.append({
            "cluster_id": lead.cluster_id,
            "lead_article_id": str(lead.id),
            "title": lead.headline,
            "explanation": _clamp_words(lead.nova_summary, 40),
            "category": lead.category,
            "category_name": cat_name,
            "country": lead.country,
            "country_name": lead.country_name,
            "country_flag": COUNTRY_BY_CODE.get(lead.country, {}).get("flag", "🌍"),
            "countries": dev_countries,
            "regions": dev_regions or [lead.region],
            "supporting_article_count": len(grp_sorted),
            "publishers": pubs,
            "is_breaking": any(a.is_breaking for a in grp_sorted),
            "published_at": lead.published_at.isoformat(),
        })
        supporting_articles.append({
            "id": str(lead.id),
            "headline": lead.headline,
            "source_name": lead.source_name,
            "source_url": lead.source_url,
            "country_flag": COUNTRY_BY_CODE.get(lead.country, {}).get("flag", "🌍"),
        })

    # Regional Highlights (strictly only regions with supporting articles)
    region_order = ["Asia", "Europe", "North America", "Latin America", "Africa", "Middle East", "Oceania"]
    by_reg: dict[str, list[GlobalNewsArticle]] = {}
    for art in all_articles:
        if art.region in region_order:
            by_reg.setdefault(art.region, []).append(art)
    regional_highlights = []
    for reg in region_order:
        r_arts = by_reg.get(reg)
        if not r_arts:
            continue
        r_arts_sorted = sorted(r_arts, key=lambda a: (a.importance_score, a.published_at), reverse=True)
        top_r = r_arts_sorted[0]
        regional_highlights.append({
            "region": reg,
            "article_count": len(r_arts),
            "lead_article_id": str(top_r.id),
            "headline": top_r.headline,
            "summary": top_r.nova_summary,
            "source_name": top_r.source_name,
            "country_flag": COUNTRY_BY_CODE.get(top_r.country, {}).get("flag", "🌍"),
        })

    # Breaking News Overview
    if breaking_arts:
        top_brk = sorted(breaking_arts, key=lambda a: a.published_at, reverse=True)[:3]
        breaking_overview = (
            f"{len(breaking_arts)} breaking alert{'s' if len(breaking_arts) != 1 else ''} active: "
            + " · ".join(f"{a.source_name}: {a.headline}" for a in top_brk)
        )
    else:
        breaking_overview = "No active breaking news alerts in the current filter."

    # Dailyhunt-style Digest: 5-8 short highlights (15-25 words each)
    digest_items = _synthesize_digest_via_gemini(key_developments, target_lang=target_lang)
    ai_status = "gemini"
    if not digest_items:
        last_good = cache.get(f"nexus_ai_pulse:overview_digest_last_good:{target_lang}")
        if last_good and not category and not country and not language:
            digest_items = last_good
            ai_status = "cached_fallback"
        elif key_developments:
            digest_items = [
                {
                    "article_id": d["lead_article_id"],
                    "flag": d.get("country_flag", "🌍"),
                    "label": d.get("country_name") if d.get("country") not in ("", "GL") else d["category_name"],
                    "highlight": _clamp_words(d["explanation"] or d["title"], 25),
                    "category": d["category_name"],
                    "source_name": d["publishers"][0]["source_name"] if d.get("publishers") else "Global Wire",
                    "source_url": d["publishers"][0]["source_url"] if d.get("publishers") else "",
                    "published_at": d["published_at"],
                }
                for d in key_developments[:8]
            ]
            ai_status = "grounded_fallback"
        else:
            digest_items = []
            ai_status = "empty"
    elif not category and not country and not language:
        cache.set(f"nexus_ai_pulse:overview_digest_last_good:{target_lang}", digest_items, timeout=86400)

    if digest_items:
        ai_summary = (
            f"{total_articles} articles from {len(publishers_repr)} publishers across "
            f"{len(countries_repr)} countries."
        )
    else:
        ai_summary = "No published news articles currently match the selected filters."

    trending_hashtags = get_trending_news_hashtags(limit=12, category=category, country=country)

    payload = {
        "generated_at": now.isoformat(),
        "display_language": target_lang,
        "ai_status": ai_status,
        "summary": ai_summary,
        "digest_items": digest_items,
        "breaking_overview": breaking_overview,
        "key_developments": key_developments,
        "regional_highlights": regional_highlights,
        "statistics": statistics,
        "supporting_articles": supporting_articles,
        "trending_hashtags": trending_hashtags,
    }
    cache.set(cache_key, payload, timeout=600)
    return payload


def get_news_metadata() -> dict:
    published_countries = sorted(
        {
            c.upper()
            for c in GlobalNewsArticle.objects.exclude(country="GL")
            .values_list("country", flat=True)
            .distinct()
            if c
        }
    )
    original_article_languages = sorted(
        {
            lang.lower()
            for lang in GlobalNewsArticle.objects.values_list("language", flat=True).distinct()
            if lang
        }
    )
    translated_languages = sorted(
        {
            lang.lower()
            for lang in NewsTranslation.objects.filter(translation_status="completed")
            .values_list("language_code", flat=True)
            .distinct()
            if lang
        }
    )
    ingest_metrics = cache.get("nexus_ai_pulse:ingest_metrics") or {}
    last_ingested_at = ingest_metrics.get("last_ingested_at")
    if not last_ingested_at:
        latest_created = (
            GlobalNewsArticle.objects.order_by("-ingested_at")
            .values_list("ingested_at", flat=True)
            .first()
        )
        if latest_created:
            last_ingested_at = latest_created.isoformat()
    return {
        "countries": COUNTRIES,
        "regions": REGIONS,
        "categories": CATEGORIES,
        "labels": EDITORIAL_LABELS,
        "languages": LANGUAGES,
        "coverage_summary": {
            "supported_countries_count": len([c for c in COUNTRIES if c["code"] != "GL"]),
            "custom_global_code": "GL",
            "published_countries": published_countries,
            "published_countries_count": len(published_countries),
            "supported_languages_count": len(LANGUAGES),
            "original_article_languages": original_article_languages,
            "translated_languages": translated_languages,
            "last_successful_ingestion": last_ingested_at,
        },
        "providers": credential_manager.get_health_summary(),
    }


def _detect_cluster_conflicts_and_corrections(sources: list[dict]) -> tuple[list[dict], list[dict]]:
    """
    Detect factual/numeric discrepancies and correction/update notices across
    publishers reporting the same event cluster. Never fabricates conflicts.
    """
    conflicts: list[dict] = []
    corrections: list[dict] = []

    corr_re = re.compile(
        r"\b(correction|corrected|clarification|retracted|retraction|editors?\s*note|amended|updated:)\b",
        re.I,
    )
    for s in sources:
        txt = f"{s.get('headline', '')} {s.get('nova_summary', '')}"
        m = corr_re.search(txt)
        if m:
            corrections.append({
                "article_id": s["id"],
                "source_name": s["source_name"],
                "source_url": s["source_url"],
                "published_at": s["published_at"],
                "marker": m.group(1),
                "headline": s["headline"],
            })

    if len(sources) >= 2:
        # Check differing significant numeric figures (excluding 4-digit years 1900-2099)
        pub_nums: dict[str, set[str]] = {}
        for s in sources:
            txt = f"{s.get('headline', '')} {s.get('nova_summary', '')}"
            nums = {
                n for n in re.findall(r"\b\d+(?:\.\d+)?%?\b", txt)
                if not (len(n) == 4 and n.startswith(("19", "20")))
            }
            if nums:
                pub_nums[s["source_name"]] = nums
        if len(pub_nums) >= 2:
            sets = list(pub_nums.values())
            if any(sets[0] != other for other in sets[1:]):
                details = [f"{pub}: {', '.join(sorted(vals)[:3])}" for pub, vals in pub_nums.items()]
                conflicts.append({
                    "type": "numeric_discrepancy",
                    "detail": "Publishers cite differing figures (" + "; ".join(details[:3]) + ")",
                    "publishers": list(pub_nums.keys()),
                })

        # Check opposing claim cues across publishers
        opposing_pairs = [
            ("confirm", "deny"),
            ("approved", "rejected"),
            ("rose", "fell"),
            ("surged", "dropped"),
        ]
        for pos, neg in opposing_pairs:
            pos_pubs = [s["source_name"] for s in sources if pos in f"{s.get('headline', '')} {s.get('nova_summary', '')}".lower()]
            neg_pubs = [s["source_name"] for s in sources if neg in f"{s.get('headline', '')} {s.get('nova_summary', '')}".lower()]
            if pos_pubs and neg_pubs and set(pos_pubs) != set(neg_pubs):
                conflicts.append({
                    "type": "opposing_claim",
                    "detail": f"Divergent framing detected ('{pos}' in {', '.join(pos_pubs[:2])} vs '{neg}' in {', '.join(neg_pubs[:2])})",
                    "publishers": sorted(set(pos_pubs) | set(neg_pubs)),
                })

    return conflicts, corrections


def get_related_coverage(article_id: str, lang: str = "en") -> dict:
    """
    NEXUS AI PULSE 1.8 Global News Intelligence:
    - AI/keyword event clustering across ±48h
    - Chronological timeline of developing stories
    - Side-by-side publisher coverage comparison
    - Conflicting-information detection & correction tracking
    - Source attribution, evidence links, and multilingual AI summary (when quota available)
    """
    article = GlobalNewsArticle.objects.get(id=article_id)
    target_lang = (lang or "en").strip().lower()
    cluster_articles = list(
        GlobalNewsArticle.objects.filter(cluster_id=article.cluster_id).order_by("-published_at", "-id")[:12]
    )

    # Expand cluster with high-overlap (±48h) stories if cluster has few exact matches
    if len(cluster_articles) < 4:
        base_tokens = set(_compute_cluster_id(article.headline).split("-"))
        if len(base_tokens) >= 2:
            window_start = article.published_at - timedelta(hours=48)
            window_end = article.published_at + timedelta(hours=48)
            seen_ids = {a.id for a in cluster_articles}
            candidates = GlobalNewsArticle.objects.filter(
                published_at__gte=window_start,
                published_at__lte=window_end,
            ).exclude(id__in=seen_ids).order_by("-published_at")[:60]
            for cand in candidates:
                cand_tokens = set(_compute_cluster_id(cand.headline).split("-"))
                union = base_tokens | cand_tokens
                if union and (len(base_tokens & cand_tokens) / len(union)) >= 0.45:
                    cluster_articles.append(cand)
                    if len(cluster_articles) >= 12:
                        break

    if not cluster_articles:
        cluster_articles = [article]

    tr_map = {}
    if target_lang and target_lang not in ("original", "all"):
        tr_map = get_or_create_translations(
            cluster_articles, target_lang, allow_remote=True, max_remote_batch=1
        )

    sources = [
        serialize_article(a, translation=tr_map.get(str(a.id)), requested_lang=target_lang)
        for a in cluster_articles
    ]
    publishers = []
    seen_pub = set()
    for s in sources:
        if s["source_name"] not in seen_pub:
            seen_pub.add(s["source_name"])
            publishers.append(s["source_name"])

    lead = sources[0]
    if len(publishers) > 1:
        event_summary = (
            f"Reported by {len(publishers)} publishers ({', '.join(publishers[:5])}): "
            f"{lead['nova_summary']}"
        )
    else:
        event_summary = f"Reported by {lead['source_name']}: {lead['nova_summary']}"

    conflicts, corrections = _detect_cluster_conflicts_and_corrections(sources)
    timeline = [
        {
            "article_id": s["id"],
            "published_at": s["published_at"],
            "source_name": s["source_name"],
            "country_flag": s["country_flag"],
            "headline": s["headline"],
            "is_correction": any(c["article_id"] == s["id"] for c in corrections),
        }
        for s in sorted(sources, key=lambda x: x["published_at"])
    ]
    evidence_links = [
        {
            "source_name": s["source_name"],
            "source_url": s["source_url"],
            "published_at": s["published_at"],
            "provider": s["provider"],
        }
        for s in sources
    ]

    return {
        "article_id": str(article.id),
        "cluster_id": article.cluster_id,
        "publisher_count": len(publishers),
        "publishers": publishers,
        "event_summary": event_summary,
        "summary_language": lead.get("display_language", "en"),
        "has_conflicts": len(conflicts) > 0,
        "conflicts": conflicts,
        "has_corrections": len(corrections) > 0,
        "corrections": corrections,
        "timeline": timeline,
        "evidence_links": evidence_links,
        "sources": sources,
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

    genuine_image_count = sum(1 for a in all_articles if a.image_url)
    nova_placeholder_count = total - genuine_image_count
    genuine_image_pct = round((genuine_image_count / total) * 100, 1) if total else 0.0
    visual_coverage_pct = 100.0 if total else 0.0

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
        "visual_coverage": {
            "total_articles": total,
            "genuine_image_count": genuine_image_count,
            "genuine_image_coverage_pct": genuine_image_pct,
            "nova_placeholder_count": nova_placeholder_count,
            "visual_coverage_pct": visual_coverage_pct,
        },
    }


def backfill_missing_images(batch_size: int = 20) -> dict:
    """
    Idempotent controlled-batch image backfill for articles lacking genuine publisher images.
    Preserves existing valid images, caches permanent failures, retries transient errors once,
    and records extraction telemetry in `nexus_ai_pulse:image_metrics`.
    """
    missing_qs = GlobalNewsArticle.objects.filter(image_url="").order_by("-published_at")[:batch_size]
    attempted = 0
    succeeded = 0
    broken_rejected = 0
    failed_permanent = 0
    skipped_cached_fail = 0

    for art in missing_qs:
        fail_key = f"nexus_ai_pulse:img_perm_fail:{art.url_hash}"
        if cache.get(fail_key):
            skipped_cached_fail += 1
            continue
        attempted += 1
        img = _fetch_og_image(art.source_url, validate=True)
        if not img:
            # Retry once on potential transient failure
            img = _fetch_og_image(art.source_url, validate=True)
        if img:
            val = validate_image_url(img)
            if val.get("valid"):
                art.image_url = img[:950]
                art.save(update_fields=["image_url", "updated_at"])
                succeeded += 1
                continue
            broken_rejected += 1
        failed_permanent += 1
        cache.set(fail_key, True, timeout=IMAGE_FAILURE_RETRY_TTL_SECONDS)

    if succeeded > 0:
        _bump_cache_version()

    prev = cache.get("nexus_ai_pulse:image_metrics") or {}
    total_attempted = int(prev.get("attempted", 0)) + attempted
    total_succeeded = int(prev.get("succeeded", 0)) + succeeded
    total_broken = int(prev.get("broken_rejected", 0)) + broken_rejected
    total_perm_fail = int(prev.get("failed_permanent", 0)) + failed_permanent
    metrics = {
        "attempted": total_attempted,
        "succeeded": total_succeeded,
        "broken_rejected": total_broken,
        "failed_permanent": total_perm_fail,
        "success_rate_pct": round((total_succeeded / total_attempted) * 100, 1) if total_attempted else 100.0,
        "last_backfill_at": datetime.now(timezone.utc).isoformat(),
    }
    cache.set("nexus_ai_pulse:image_metrics", metrics, timeout=86400)
    return {
        "batch_attempted": attempted,
        "batch_succeeded": succeeded,
        "batch_broken_rejected": broken_rejected,
        "batch_failed_permanent": failed_permanent,
        "skipped_cached_fail": skipped_cached_fail,
        **metrics,
    }


def backfill_missing_summaries(batch_size: int = 30) -> dict:
    """
    Audit all GlobalNewsArticle rows and backfill missing/unusable/overlong summaries
    in controlled batches (prioritizing breaking & newest articles).
    Preserves existing valid 15-50 word summaries and caches permanent failures.
    """
    all_arts = list(
        GlobalNewsArticle.objects.all().order_by("-is_breaking", "-published_at")
    )
    attempted = 0
    succeeded = 0
    condensed = 0
    failed = 0
    skipped_cached = 0
    already_valid = 0

    for art in all_arts:
        cur = (art.nova_summary or "").strip()
        if _is_valid_descriptive_paragraph(cur, art.headline):
            already_valid += 1
            continue
        words = cur.split()
        if not _RAW_TIMESTAMP_RE.match(cur) and len(words) > 75:
            art.nova_summary = _clamp_words(cur, 70)
            art.save(update_fields=["nova_summary", "updated_at"])
            condensed += 1
            continue

        if attempted >= batch_size:
            continue
        fail_key = f"nexus_ai_pulse:desc_perm_fail:{art.url_hash}"
        if cache.get(fail_key):
            skipped_cached += 1
            continue

        attempted += 1
        new_sum = _summarize_article(
            art.headline,
            "" if _RAW_TIMESTAMP_RE.match(cur) else cur,
            art.source_name,
            source_url=art.source_url,
        )
        if new_sum and len(new_sum.split()) > len(words):
            art.nova_summary = new_sum
            art.save(update_fields=["nova_summary", "updated_at"])
            succeeded += 1
        elif _is_valid_short_summary(cur, art.headline):
            # Preserve existing accurate short summary if publisher page had no longer text
            already_valid += 1
        else:
            if _RAW_TIMESTAMP_RE.match(cur):
                art.nova_summary = ""
                art.save(update_fields=["nova_summary", "updated_at"])
            failed += 1
            cache.set(fail_key, True, timeout=IMAGE_FAILURE_RETRY_TTL_SECONDS)

    if succeeded > 0 or condensed > 0:
        _bump_cache_version()

    prev = cache.get("nexus_ai_pulse:summary_metrics") or {}
    tot_att = int(prev.get("attempted", 0)) + attempted
    tot_suc = int(prev.get("succeeded", 0)) + succeeded
    tot_fail = int(prev.get("failed", 0)) + failed
    metrics = {
        "attempted": tot_att,
        "succeeded": tot_suc,
        "failed": tot_fail,
        "last_backfill_at": datetime.now(timezone.utc).isoformat(),
    }
    cache.set("nexus_ai_pulse:summary_metrics", metrics, timeout=86400)
    return {
        "already_valid": already_valid,
        "batch_attempted": attempted,
        "batch_succeeded": succeeded,
        "batch_condensed": condensed,
        "batch_failed": failed,
        "skipped_cached": skipped_cached,
        **metrics,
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

    genuine_image_count = GlobalNewsArticle.objects.exclude(image_url="").count()
    nova_placeholder_count = max(0, total_articles - genuine_image_count)
    genuine_image_pct = round((genuine_image_count / total_articles) * 100, 1) if total_articles else 0.0
    visual_coverage_pct = 100.0 if total_articles else 0.0
    img_metrics = cache.get("nexus_ai_pulse:image_metrics") or {}
    perm_failed_count = 0
    for u_hash in GlobalNewsArticle.objects.filter(image_url="").values_list("url_hash", flat=True):
        if cache.get(f"nexus_ai_pulse:img_perm_fail:{u_hash}"):
            perm_failed_count += 1
    pending_backfill = max(0, nova_placeholder_count - perm_failed_count)

    all_sum_rows = list(GlobalNewsArticle.objects.values_list("nova_summary", "headline", "url_hash"))
    valid_descriptions_count = 0
    valid_summaries_count = 0
    concise_publisher_summaries_count = 0
    unavailable_summaries_count = 0
    sum_perm_failed = 0
    word_counts: list[int] = []
    for s_txt, s_head, s_hash in all_sum_rows:
        s_clean = (s_txt or "").strip()
        w_cnt = len(s_clean.split())
        if _is_valid_descriptive_paragraph(s_clean, s_head):
            valid_descriptions_count += 1
            valid_summaries_count += 1
            word_counts.append(w_cnt)
        elif _is_valid_short_summary(s_clean, s_head):
            valid_summaries_count += 1
            word_counts.append(w_cnt)
        elif (
            s_clean
            and not _RAW_TIMESTAMP_RE.match(s_clean)
            and s_clean.lower() != (s_head or "").strip().lower()
            and 8 <= w_cnt < 15
        ):
            concise_publisher_summaries_count += 1
            word_counts.append(w_cnt)
        else:
            unavailable_summaries_count += 1
            if cache.get(f"nexus_ai_pulse:desc_perm_fail:{s_hash}") or cache.get(f"nexus_ai_pulse:sum_perm_fail:{s_hash}"):
                sum_perm_failed += 1
    missing_summaries_count = max(0, total_articles - valid_summaries_count)
    summary_pending_count = max(0, unavailable_summaries_count - sum_perm_failed)
    summary_coverage_pct = round((valid_summaries_count / total_articles) * 100, 1) if total_articles else 0.0
    description_coverage_pct = round((valid_descriptions_count / total_articles) * 100, 1) if total_articles else 0.0
    usable_summary_coverage_pct = (
        round(((valid_summaries_count + concise_publisher_summaries_count) / total_articles) * 100, 1)
        if total_articles
        else 0.0
    )
    avg_summary_word_count = round(sum(word_counts) / len(word_counts), 1) if word_counts else 0.0

    sum_metrics = cache.get("nexus_ai_pulse:summary_metrics") or {}
    return {
        "total_articles": total_articles,
        "valid_descriptions_count": valid_descriptions_count,
        "description_coverage_pct": description_coverage_pct,
        "valid_summaries_count": valid_summaries_count,
        "concise_publisher_summaries_count": concise_publisher_summaries_count,
        "unavailable_summaries_count": unavailable_summaries_count,
        "missing_summaries_count": missing_summaries_count,
        "summary_pending_count": summary_pending_count,
        "summary_failures_count": sum_perm_failed,
        "summary_recovered_count": int(sum_metrics.get("succeeded", 0)),
        "last_summary_backfill_at": sum_metrics.get("last_backfill_at"),
        "summary_coverage_pct": summary_coverage_pct,
        "usable_summary_coverage_pct": usable_summary_coverage_pct,
        "avg_summary_word_count": avg_summary_word_count,
        "genuine_image_count": genuine_image_count,
        "genuine_image_coverage_pct": genuine_image_pct,
        "nova_placeholder_count": nova_placeholder_count,
        "visual_coverage_pct": visual_coverage_pct,
        "broken_image_count": int(img_metrics.get("broken_rejected", 0)),
        "image_extraction_success_rate_pct": img_metrics.get("success_rate_pct", genuine_image_pct),
        "pending_image_backfill_count": pending_backfill,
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
        "articles_by_category": {
            row["category"]: row["cnt"]
            for row in GlobalNewsArticle.objects.values("category").annotate(cnt=Count("id"))
        },
        "empty_categories": [
            c["slug"]
            for c in CATEGORIES
            if not GlobalNewsArticle.objects.filter(category=c["slug"]).exists()
        ],
        "sports_metrics": {
            "total_matches": SportsMatchRecord.objects.count(),
            "live_matches": SportsMatchRecord.objects.filter(status__in=["live", "halftime", "extra_time", "penalties"]).count(),
            "standings_rows": SportsStandingRecord.objects.count(),
            "competitions_supported": len(SPORTS_COMPETITIONS),
            "sports_articles": GlobalNewsArticle.objects.filter(category="sports").count(),
        },
        "weather_metrics": {
            "cities_monitored": WeatherObservation.objects.count(),
            "severe_alerts": WeatherObservation.objects.filter(is_severe=True).count(),
            "weather_articles": GlobalNewsArticle.objects.filter(category="weather").count(),
        },
        "video_metrics": {
            "total_videos": NewsVideo.objects.filter(is_valid=True).count(),
            "articles_with_video": GlobalNewsArticle.objects.exclude(video_embed_url="").count(),
        },
    }


def reclassify_existing_articles() -> dict:
    """Re-run rich category/subcategory classification on existing GlobalNewsArticle rows."""
    updated = 0
    for art in GlobalNewsArticle.objects.all():
        combined = f"{art.headline} {art.nova_summary}"
        slug, name, subcat, sec, conf = classify_category_rich(combined, art.category)
        if slug != art.category or subcat != art.subcategory or sec != (art.secondary_categories or []):
            art.category = slug
            art.subcategory = subcat
            art.topic = name
            art.secondary_categories = sec
            art.classification_confidence = conf
            art.save(update_fields=["category", "subcategory", "topic", "secondary_categories", "classification_confidence", "updated_at"])
            updated += 1
    if updated > 0:
        _bump_cache_version()
    return {"reclassified": updated, "total": GlobalNewsArticle.objects.count()}


def ingest_sports_intelligence() -> dict:
    """Ingest live scores, fixtures, results, and league standings from ESPN public APIs."""
    payload = fetch_sports_data()
    upserted_matches = 0
    for m in payload.get("matches", []):
        SportsMatchRecord.objects.update_or_create(
            external_id=m["external_id"],
            defaults={
                "sport": m["sport"],
                "competition_code": m["competition_code"],
                "competition_name": m["competition_name"],
                "country": m["country"],
                "is_womens": m["is_womens"],
                "home_team": m["home_team"],
                "away_team": m["away_team"],
                "home_score": m["home_score"],
                "away_score": m["away_score"],
                "status": m["status"],
                "status_detail": m["status_detail"],
                "kickoff_at": m["kickoff_at"],
                "venue": m["venue"],
                "scorers": m["scorers"],
                "stats": m["stats"],
                "provider": m["provider"],
                "source_url": m["source_url"],
            },
        )
        upserted_matches += 1

    upserted_standings = 0
    for s in payload.get("standings", []):
        SportsStandingRecord.objects.update_or_create(
            competition_code=s["competition_code"],
            team_name=s["team_name"],
            season=s["season"],
            defaults={
                "competition_name": s["competition_name"],
                "sport": s["sport"],
                "position": s["position"],
                "played": s["played"],
                "won": s["won"],
                "drawn": s["drawn"],
                "lost": s["lost"],
                "goals_for": s["goals_for"],
                "goals_against": s["goals_against"],
                "goal_difference": s["goal_difference"],
                "points": s["points"],
                "qualification_status": s["qualification_status"],
                "provider": s["provider"],
            },
        )
        upserted_standings += 1

    return {
        "matches_upserted": upserted_matches,
        "standings_upserted": upserted_standings,
        "provider_status": credential_manager.get_health_summary().get("espn_sports"),
    }


def _classify_transfer_label(text: str) -> str:
    low = (text or "").lower()
    if any(w in low for w in ("official", "confirmed", "signs for", "signed", "completed move", "unveiled")):
        return "Officially confirmed"
    if any(w in low for w in ("announced", "joins", "agrees to join")):
        return "Officially announced"
    if any(w in low for w in ("agreed", "agreement", "done deal", "medical")):
        return "Reported agreement"
    if any(w in low for w in ("talks", "negotiating", "negotiations", "bid", "offer")):
        return "Negotiations reported"
    if any(w in low for w in ("denied", "ruled out", "rejected", "withdrawn")):
        return "Denied or withdrawn"
    return "Rumour"


def get_sports_intelligence(
    *,
    sport: str = "",
    competition: str = "",
    status: str = "",
    q: str = "",
    womens_only: bool = False,
    user=None,
) -> dict:
    """Return structured live scores, fixtures, results, standings, sports news, transfers & sports videos."""
    qs = SportsMatchRecord.objects.all()
    if sport and sport != "all":
        qs = qs.filter(sport=sport)
    if competition and competition != "all":
        qs = qs.filter(competition_code=competition)
    if womens_only:
        qs = qs.filter(is_womens=True)
    if q:
        qs = qs.filter(
            Q(home_team__icontains=q)
            | Q(away_team__icontains=q)
            | Q(competition_name__icontains=q)
        )

    def _ser_match(m: SportsMatchRecord) -> dict:
        return {
            "id": str(m.id),
            "external_id": m.external_id,
            "sport": m.sport,
            "competition_code": m.competition_code,
            "competition_name": m.competition_name,
            "country": m.country,
            "is_womens": m.is_womens,
            "home_team": m.home_team,
            "away_team": m.away_team,
            "home_score": m.home_score,
            "away_score": m.away_score,
            "status": m.status,
            "status_detail": m.status_detail,
            "kickoff_at": m.kickoff_at.isoformat(),
            "venue": m.venue,
            "scorers": m.scorers or [],
            "provider": m.provider,
            "source_url": m.source_url,
            "updated_at": m.updated_at.isoformat(),
        }

    all_matches = list(qs[:120])
    live_matches = [_ser_match(m) for m in all_matches if m.status in ("live", "halftime", "extra_time", "penalties")]
    fixtures = [_ser_match(m) for m in all_matches if m.status in ("scheduled", "postponed")][:30]
    results = sorted(
        [_ser_match(m) for m in all_matches if m.status == "fulltime"],
        key=lambda x: x["kickoff_at"],
        reverse=True,
    )[:30]

    standings_qs = SportsStandingRecord.objects.all()
    if competition and competition != "all":
        standings_qs = standings_qs.filter(competition_code=competition)
    else:
        standings_qs = standings_qs.filter(competition_code="eng.1")
    standings = [
        {
            "competition_code": s.competition_code,
            "competition_name": s.competition_name,
            "season": s.season,
            "position": s.position,
            "team_name": s.team_name,
            "played": s.played,
            "won": s.won,
            "drawn": s.drawn,
            "lost": s.lost,
            "goals_for": s.goals_for,
            "goals_against": s.goals_against,
            "goal_difference": s.goal_difference,
            "points": s.points,
            "qualification_status": s.qualification_status,
            "provider": s.provider,
        }
        for s in standings_qs.order_by("position")[:25]
    ]

    news_qs = GlobalNewsArticle.objects.filter(category="sports")
    if sport == "football" or (competition and "." in competition):
        news_qs = news_qs.filter(Q(subcategory__iexact="Football") | Q(headline__icontains="football") | Q(headline__icontains="soccer") | Q(headline__icontains="premier league"))
    elif sport == "cricket":
        news_qs = news_qs.filter(Q(subcategory__iexact="Cricket") | Q(headline__icontains="cricket") | Q(headline__icontains="ipl"))
    if q:
        news_qs = news_qs.filter(Q(headline__icontains=q) | Q(nova_summary__icontains=q))
    sports_news = [serialize_article(a) for a in news_qs.order_by("-published_at")[:15]]

    transfer_qs = GlobalNewsArticle.objects.filter(category="sports").filter(
        Q(headline__icontains="transfer")
        | Q(headline__icontains="sign")
        | Q(headline__icontains="loan")
        | Q(headline__icontains="contract")
        | Q(headline__icontains="manager")
    ).order_by("-published_at")[:10]
    transfer_news = [
        {
            **serialize_article(a),
            "transfer_status": _classify_transfer_label(f"{a.headline} {a.nova_summary}"),
        }
        for a in transfer_qs
    ]

    sports_videos = [
        {
            "id": str(v.id),
            "title": v.title,
            "video_url": v.video_url,
            "embed_url": v.embed_url,
            "thumbnail_url": v.thumbnail_url,
            "channel_name": v.channel_name,
            "video_type": v.video_type,
            "published_at": v.published_at.isoformat(),
        }
        for v in NewsVideo.objects.filter(is_valid=True, category="sports").order_by("-published_at")[:8]
    ]

    return {
        "competitions": SPORTS_COMPETITIONS,
        "live_matches": live_matches,
        "fixtures": fixtures,
        "results": results,
        "standings": standings,
        "sports_news": sports_news,
        "transfer_news": transfer_news,
        "sports_videos": sports_videos,
        "providers": {
            k: credential_manager.get_health_summary().get(k)
            for k in ("espn_sports", "football_data", "api_football")
        },
    }


def ingest_weather_intelligence() -> dict:
    """Ingest real-time global weather conditions & forecasts from Open-Meteo."""
    obs_list = fetch_weather_data()
    upserted = 0
    for o in obs_list:
        WeatherObservation.objects.update_or_create(
            city=o["city"],
            defaults={
                "country": o["country"],
                "country_name": o["country_name"],
                "region": o["region"],
                "latitude": o["latitude"],
                "longitude": o["longitude"],
                "temperature_c": o["temperature_c"],
                "apparent_temperature_c": o["apparent_temperature_c"],
                "humidity_pct": o["humidity_pct"],
                "wind_kph": o["wind_kph"],
                "condition": o["condition"],
                "weather_code": o["weather_code"],
                "is_severe": o["is_severe"],
                "alert_summary": o["alert_summary"],
                "daily_forecast": o["daily_forecast"],
                "observed_at": o["observed_at"],
                "provider": o["provider"],
            },
        )
        upserted += 1
    return {
        "cities_upserted": upserted,
        "provider_status": credential_manager.get_health_summary().get("open_meteo"),
    }


def get_weather_intelligence(*, region: str = "", severe_only: bool = False, user=None) -> dict:
    """Return real-time global city weather observations, severe alerts, and weather news."""
    qs = WeatherObservation.objects.all()
    if region and region != "all":
        qs = qs.filter(region__iexact=region)
    if severe_only:
        qs = qs.filter(is_severe=True)

    observations = [
        {
            "id": str(w.id),
            "city": w.city,
            "country": w.country,
            "country_name": w.country_name,
            "region": w.region,
            "temperature_c": w.temperature_c,
            "apparent_temperature_c": w.apparent_temperature_c,
            "humidity_pct": w.humidity_pct,
            "wind_kph": w.wind_kph,
            "condition": w.condition,
            "is_severe": w.is_severe,
            "alert_summary": w.alert_summary,
            "daily_forecast": w.daily_forecast or [],
            "observed_at": w.observed_at.isoformat(),
            "updated_at": w.updated_at.isoformat(),
            "provider": w.provider,
        }
        for w in qs
    ]
    severe_alerts = [o for o in observations if o["is_severe"]]
    weather_news = [
        serialize_article(a)
        for a in GlobalNewsArticle.objects.filter(category="weather").order_by("-published_at")[:12]
    ]
    return {
        "observations": observations,
        "severe_alerts": severe_alerts,
        "weather_news": weather_news,
        "providers": {
            k: credential_manager.get_health_summary().get(k)
            for k in ("open_meteo", "openweather")
        },
    }


def ingest_video_intelligence() -> dict:
    """Ingest legitimate official channel videos from YouTube Atom feeds (zero API key)."""
    vids = fetch_youtube_publisher_videos(limit_per_channel=4)
    created = 0
    updated = 0
    for v in vids:
        _, is_new = NewsVideo.objects.update_or_create(
            video_url=v["video_url"],
            defaults={
                "embed_url": v["embed_url"],
                "title": v["title"],
                "thumbnail_url": v["thumbnail_url"],
                "provider": v["provider"],
                "channel_name": v["channel_name"],
                "category": v["category"],
                "video_type": v["video_type"],
                "language": v["language"],
                "is_valid": True,
                "published_at": v["published_at"],
            },
        )
        if is_new:
            created += 1
        else:
            updated += 1
    return {
        "videos_created": created,
        "videos_updated": updated,
        "total_videos": NewsVideo.objects.filter(is_valid=True).count(),
        "provider_status": credential_manager.get_health_summary().get("youtube_feeds"),
    }


def get_video_intelligence(*, category: str = "", video_type: str = "", q: str = "", limit: int = 20, offset: int = 0) -> dict:
    """Return paginated verified NewsVideo records with category/video_type/search filters."""
    qs = NewsVideo.objects.filter(is_valid=True)
    if category and category != "all":
        qs = qs.filter(category=category)
    if video_type and video_type != "all":
        qs = qs.filter(video_type__iexact=video_type)
    if q:
        qs = qs.filter(Q(title__icontains=q) | Q(channel_name__icontains=q))
    total = qs.count()
    items = list(qs.order_by("-published_at")[offset:offset + limit])
    return {
        "results": [
            {
                "id": str(v.id),
                "article_id": str(v.article_id) if v.article_id else None,
                "title": v.title,
                "video_url": v.video_url,
                "embed_url": v.embed_url,
                "thumbnail_url": v.thumbnail_url,
                "provider": v.provider,
                "channel_name": v.channel_name,
                "category": v.category,
                "video_type": v.video_type,
                "duration": v.duration,
                "language": v.language,
                "published_at": v.published_at.isoformat(),
            }
            for v in items
        ],
        "total_count": total,
        "has_more": (offset + len(items)) < total,
        "video_types": sorted(set(NewsVideo.objects.filter(is_valid=True).values_list("video_type", flat=True))),
        "providers": {
            k: credential_manager.get_health_summary().get(k)
            for k in ("youtube_feeds", "youtube_api")
        },
    }

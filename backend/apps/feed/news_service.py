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
    """Keep summary concise (<= max_words) at complete sentence boundaries without appending artificial ellipses."""
    clean = _strip_markdown_noise(text)
    if not clean:
        return ""
    if clean.endswith(("...", "…", "[…]", "[...]")):
        m = re.match(r'^(.+[.!?।\u061f]["\'\)\]\u201d\u2019»]*)\s+[^.!?।\u061f]+(?:\.\.\.|…|\[…\]|\[\.\.\.\])$', clean, re.S)
        if m and len(m.group(1).split()) >= 12:
            clean = m.group(1).strip()
    words = clean.split()
    if len(words) <= max_words:
        return clean
    sentences = [s.strip() for s in re.split(r"(?<=[.!?।\u061f])\s+", clean) if s.strip()]
    if len(sentences) > 1:
        kept: list[str] = []
        total = 0
        for sent in sentences:
            s_words = sent.split()
            if total + len(s_words) <= max_words:
                kept.append(sent)
                total += len(s_words)
            elif not kept and len(s_words) <= max_words + 25:
                kept.append(sent)
                break
            else:
                break
        if kept:
            return " ".join(kept)
    elif sentences and len(sentences[0].split()) <= max_words + 25:
        return sentences[0]
    truncated = " ".join(words[:max_words]).rstrip(",;:")
    return truncated if truncated.endswith((".", "!", "?", "।", "\u061f")) else f"{truncated}."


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
        if pub_at > now:
            pub_at = now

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

    if touched_articles:
        new_batch = sorted(
            touched_articles,
            key=lambda a: _translation_priority_key(a, now),
        )
        for target_code in ("ta", "ru", "hi", "ar", "ml"):
            for i in range(0, len(new_batch), 10):
                try:
                    get_or_create_translations(new_batch[i : i + 10], target_code, allow_remote=True, max_remote_batch=10)
                except Exception:
                    pass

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


def _record_translation_metric(
    *,
    cache_hits: int = 0,
    translated: int = 0,
    failures: int = 0,
    latency_ms: float = 0.0,
    tokens: int = 0,
    provider: str = "",
):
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
        "provider_breakdown": {},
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
    if provider and (translated > 0 or failures > 0):
        pb = dict(m.get("provider_breakdown") or {})
        entry = dict(pb.get(provider) or {"translated": 0, "failures": 0})
        entry["translated"] += translated
        entry["failures"] += failures
        pb[provider] = entry
        m["provider_breakdown"] = pb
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
        "provider_breakdown": m.get("provider_breakdown") or {},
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
        return {}

    api_key = credential_manager.get_api_key("GEMINI_API_KEY")
    if not api_key:
        return {}
    lang_name = LANGUAGE_BY_CODE.get(target_lang, {}).get("name", target_lang)
    items_payload = [
        {
            "i": idx,
            "title": a.headline,
            "summary": a.nova_summary[:1200],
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
            retry_after = 900 if "free_tier_requests" in (resp.text or "") else 60
            try:
                hdr_ra = resp.headers.get("Retry-After")
                if hdr_ra:
                    retry_after = max(retry_after, int(hdr_ra))
            except Exception:
                pass
            cache.set(GEMINI_COOLDOWN_KEY, time.time() + retry_after, timeout=retry_after)
            credential_manager.record_status("gemini", "rate_limited", f"HTTP 429 cooldown {retry_after}s")
            _record_translation_metric(failures=len(articles), latency_ms=elapsed_ms, provider="gemini")
            return {}
        if not resp.ok:
            logger.warning("Gemini translation HTTP %s: %s", resp.status_code, resp.text[:200])
            _record_translation_metric(failures=len(articles), latency_ms=elapsed_ms, provider="gemini")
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
            provider="gemini",
        )
        for v in mapped.values():
            if isinstance(v, dict):
                v.setdefault("provider_model", model)
        return mapped
    except Exception as exc:
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        logger.warning("Batch translation to %s failed: %s", target_lang, exc)
        _record_translation_metric(failures=len(articles), latency_ms=elapsed_ms, provider="gemini")
        return {}


def _gtx_translate_text(text: str, source_lang: str, target_lang: str) -> str:
    clean = (text or "").strip()
    if not clean:
        return ""
    resp = requests.get(
        "https://translate.googleapis.com/translate_a/single",
        params={
            "client": "gtx",
            "sl": source_lang or "auto",
            "tl": target_lang,
            "dt": "t",
            "q": clean[:1200],
        },
        timeout=8,
    )
    if not resp.ok:
        raise RuntimeError(f"GTX HTTP {resp.status_code}")
    payload = resp.json()
    return "".join(seg[0] for seg in (payload[0] or []) if seg and seg[0]).strip()


def _translate_batch_via_gtx(articles: list[GlobalNewsArticle], target_lang: str) -> dict[str, dict]:
    """Translate articles via Google public GTX endpoint when Gemini quota is exhausted."""
    if not articles:
        return {}
    t0 = time.perf_counter()
    mapped: dict[str, dict] = {}
    failures = 0
    for art in articles:
        src_lang = (art.language or "en").lower()
        try:
            tr_title = _gtx_translate_text(art.headline, src_lang, target_lang)
            tr_sum = _gtx_translate_text(art.nova_summary[:1200], src_lang, target_lang) if art.nova_summary else ""
            if tr_title:
                mapped[str(art.id)] = {
                    "title": tr_title,
                    "summary": tr_sum or tr_title,
                    "category": art.topic or art.category,
                    "provider_model": "google-gtx-fallback",
                }
            else:
                failures += 1
        except Exception as exc:
            logger.warning("GTX translation error for %s -> %s: %s", art.id, target_lang, exc)
            failures += 1
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    _record_translation_metric(
        translated=len(mapped),
        failures=failures,
        latency_ms=elapsed_ms,
        provider="gtx_fallback",
    )
    return mapped


def _translate_batch_via_mymemory(articles: list[GlobalNewsArticle], target_lang: str) -> dict[str, dict]:
    """Secondary fallback translator via MyMemory public API."""
    if not articles:
        return {}
    t0 = time.perf_counter()
    mapped: dict[str, dict] = {}
    failures = 0
    for art in articles:
        src_lang = (art.language or "en").lower()
        try:
            r1 = requests.get(
                "https://api.mymemory.translated.net/get",
                params={"q": art.headline[:450], "langpair": f"{src_lang}|{target_lang}"},
                timeout=8,
            )
            tr_title = ((r1.json().get("responseData") or {}).get("translatedText") or "").strip() if r1.ok else ""
            tr_sum = ""
            if art.nova_summary:
                if len(art.nova_summary) <= 480:
                    chunks = [art.nova_summary]
                else:
                    sents = [s.strip() for s in re.split(r"(?<=[.!?])\s+", art.nova_summary) if s.strip()]
                    chunks = []
                    buf = ""
                    for s in sents:
                        if len(buf) + len(s) + 1 <= 480:
                            buf = f"{buf} {s}".strip()
                        else:
                            if buf:
                                chunks.append(buf)
                            buf = s[:480]
                    if buf:
                        chunks.append(buf)
                parts = []
                for chunk in chunks:
                    r2 = requests.get(
                        "https://api.mymemory.translated.net/get",
                        params={"q": chunk, "langpair": f"{src_lang}|{target_lang}"},
                        timeout=8,
                    )
                    part = ((r2.json().get("responseData") or {}).get("translatedText") or "").strip() if r2.ok else ""
                    if part:
                        parts.append(part)
                tr_sum = " ".join(parts).strip()
            if tr_title:
                mapped[str(art.id)] = {
                    "title": tr_title,
                    "summary": tr_sum or tr_title,
                    "category": art.topic or art.category,
                    "provider_model": "mymemory-fallback",
                }
            else:
                failures += 1
        except Exception:
            failures += 1
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    _record_translation_metric(
        translated=len(mapped),
        failures=failures,
        latency_ms=elapsed_ms,
        provider="mymemory_fallback",
    )
    return mapped


def _translate_articles_with_fallback(articles: list[GlobalNewsArticle], target_lang: str) -> dict[str, dict]:
    """
    Multi-provider translation pipeline:
    1. Gemini (skipped immediately when in HTTP 429 cooldown so quota is never wasted)
    2. Google GTX public fallback
    3. MyMemory public fallback for any remaining untranslated articles
    """
    if not articles:
        return {}
    mapped = _translate_batch_via_gemini(articles, target_lang)
    remaining = [a for a in articles if str(a.id) not in mapped]
    if remaining:
        gtx_mapped = _translate_batch_via_gtx(remaining, target_lang)
        mapped.update(gtx_mapped)
        remaining = [a for a in remaining if str(a.id) not in mapped]
    if remaining:
        mm_mapped = _translate_batch_via_mymemory(remaining, target_lang)
        mapped.update(mm_mapped)
    return mapped


_DIGIT_TRANS_TABLE = str.maketrans("٠١٢٣٤٥٦٧٨٩०१२३४५६७८९௦௧௨௩௪௫௬௭௮௯൦൧൨൩൪൫൬൭൮൯", "0123456789" * 4)
_BAD_TR_MARKERS = ("mymemory warning", "query length limit", "please select", "<!doctype", "<html")


def _validate_translation_quality(
    src_title: str,
    src_summary: str,
    tr_title: str,
    tr_summary: str,
    target_lang: str,
) -> tuple[bool, str]:
    """
    Validate translated news headline & description for non-emptiness, absence of error banners,
    script divergence for non-Latin targets, and preservation of key numbers/statistics.
    """
    t_clean = (tr_title or "").strip()
    if len(t_clean) < 3:
        return False, "empty_title"
    low_t = t_clean.lower()
    low_s = (tr_summary or "").strip().lower()
    if any(m in low_t or m in low_s for m in _BAD_TR_MARKERS):
        return False, "provider_error_banner"
    if target_lang in ("ta", "ru", "hi", "ar", "ml") and len((src_title or "").strip()) > 18:
        if t_clean.lower() == (src_title or "").strip().lower():
            return False, "untranslated_identical_to_source"
    norm_src = re.sub(r"(?<=\d)[,\u00a0\s](?=\d{3}\b)", "", (src_title or "").translate(_DIGIT_TRANS_TABLE))
    src_nums = set(re.findall(r"\d+", norm_src))
    if src_nums:
        norm_tr = re.sub(r"(?<=\d)[,\u00a0\s](?=\d{3}\b)", "", t_clean.translate(_DIGIT_TRANS_TABLE))
        tr_nums = set(re.findall(r"\d+", norm_tr))
        if not src_nums.issubset(tr_nums):
            return False, "dropped_headline_numbers"
    return True, "ok"


def _translation_priority_key(article: GlobalNewsArticle, now: datetime | None = None) -> tuple[int, float]:
    """
    Priority ordering for multilingual translation:
    P0: Breaking news
    P1: Latest news (<= 24h)
    P2: Trending stories
    P3: Sports & live events
    P4: Older articles
    """
    ref = now or datetime.now(timezone.utc)
    if article.is_breaking:
        tier = 0
    elif (ref - article.published_at).total_seconds() <= 86400:
        tier = 1
    elif article.is_trending:
        tier = 2
    elif article.category == "sports":
        tier = 3
    else:
        tier = 4
    return (tier, -article.published_at.timestamp())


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

    now_ref = datetime.now(timezone.utc)
    missing = sorted(
        [
            a for a in need_translation
            if str(a.id) not in existing or existing[str(a.id)].translation_status != "completed"
        ],
        key=lambda a: _translation_priority_key(a, now_ref),
    )

    if missing and allow_remote:
        to_translate = missing[:max_remote_batch]
        translated_map = _translate_articles_with_fallback(to_translate, target_lang)
        for art in to_translate:
            aid = str(art.id)
            t_data = translated_map.get(aid)
            if isinstance(t_data, dict) and t_data.get("title"):
                cand_title = sanitize_text(t_data["title"], max_len=480)
                cand_sum = sanitize_text(t_data.get("summary") or art.nova_summary, max_len=1000)
                q_ok, q_reason = _validate_translation_quality(
                    art.headline,
                    art.nova_summary,
                    cand_title,
                    cand_sum,
                    target_lang,
                )
                if q_ok:
                    tr, _ = NewsTranslation.objects.update_or_create(
                        article=art,
                        language_code=target_lang,
                        translation_version=TRANSLATION_VERSION,
                        defaults={
                            "translated_title": cand_title,
                            "translated_summary": cand_sum,
                            "translated_category": sanitize_text(t_data.get("category") or art.topic, max_len=75),
                            "translation_status": "completed",
                            "translation_model": sanitize_text(str(t_data.get("provider_model") or "google-gtx-fallback"), max_len=60),
                        },
                    )
                    existing[aid] = tr
                    continue
                logger.warning("Rejected low-quality translation for %s -> %s: %s", art.id, target_lang, q_reason)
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
    try:
        cached = cache.get(cache_key)
    except Exception:
        cached = None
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

        # Prevent future-dated articles from dominating the feed
        qs = qs.filter(published_at__lte=datetime.now(timezone.utc) + timedelta(minutes=2))

        decoded = decode_cursor(cursor)
        if decoded:
            c_dt, c_id = decoded
            qs = qs.filter(
                Q(published_at__lt=c_dt)
                | Q(published_at=c_dt, id__lt=c_id)
            )

        is_unfiltered_global_first_page = (
            not decoded
            and not breaking
            and not trending
            and (not category or category.lower() == "all")
            and not country
            and not region
            and not language
            and not hashtag
            and not label
            and not q
        )
        if is_unfiltered_global_first_page:
            pool = list(qs.order_by("-published_at", "-id")[: max(limit * 4, 80)])
            has_next = len(pool) > limit
            # Interleave across categories & publishers so bursts from one feed (e.g. ESPN Sports)
            # do not stack consecutively at the top of Global Overview.
            buckets: dict[str, list] = {}
            for art in pool:
                cat_key = (art.category or "world").lower()
                buckets.setdefault(cat_key, []).append(art)
            page_items = []
            seen_ids = set()
            while len(page_items) < limit and any(buckets.values()):
                for cat_key in list(buckets.keys()):
                    if not buckets[cat_key]:
                        continue
                    art = buckets[cat_key].pop(0)
                    if art.id not in seen_ids:
                        page_items.append(art)
                        seen_ids.add(art.id)
                    if len(page_items) >= limit:
                        break
            oldest = min(page_items, key=lambda a: (a.published_at, str(a.id))) if page_items else None
            next_cursor = (
                encode_cursor(oldest.published_at, str(oldest.id))
                if has_next and oldest
                else None
            )
        else:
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
        try:
            cache.set(cache_key, cached, timeout=COMMON_FEED_CACHE_TTL)
        except Exception:
            pass

    results = [dict(item) for item in cached["results"]]

    # Overlay centralized translations when target_lang != original
    if target_lang and target_lang not in ("original", "all") and results:
        if page_items is None:
            art_ids = [item["id"] for item in results]
            art_map = {str(a.id): a for a in GlobalNewsArticle.objects.filter(id__in=art_ids)}
            page_items = [art_map[item["id"]] for item in results if item["id"] in art_map]
        try:
            tr_map = get_or_create_translations(page_items, target_lang, allow_remote=True, max_remote_batch=1)
        except Exception:
            tr_map = {}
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
    suggested_questions = generate_article_suggested_questions(
        article,
        lang=target_lang or "en",
        display_headline=serialized.get("headline", ""),
        display_summary=serialized.get("nova_summary", ""),
    )
    return {
        "article": serialized,
        "interactions": interactions,
        "intelligence": intelligence,
        "suggested_questions": suggested_questions,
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


_SUGGESTION_STOPWORDS = {
    "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of", "with", "by", "from",
    "as", "is", "are", "was", "were", "be", "been", "has", "have", "had", "will", "would", "could",
    "should", "may", "might", "new", "after", "amid", "over", "into", "about", "more", "says", "said",
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
    "january", "february", "march", "april", "june", "july", "august", "september", "october",
    "november", "december", "global", "world", "news", "breaking", "report", "reports", "update",
    "businesses", "business", "officials", "police", "people", "experts", "analysts", "researchers",
    "sources", "users", "workers", "residents", "victims", "voters", "leaders", "company", "companies",
    "government", "authorities", "new zealand", "united states", "united kingdom", "australia", "india",
}

_ASK_QUESTION_TEMPLATES: dict[str, dict[str, str]] = {
    "en": {
        "announce_entity": "What exactly is {e1} announcing?",
    "ev_delivery_what": "What is a {e1} electric box van?",
    "ev_charging_how": "How does its battery and charging system work?",
    "ev_diesel_cmp": "How is it different from a diesel delivery van?",
    "ev_challenges": "What are the challenges of switching a delivery fleet to EVs?",
        "happened_entity": "What happened involving {e1}?",
        "main_dev": "What is the main development in this story?",
        "ev_env": "How could this reduce environmental impact?",
        "entity_tech": "How does {e2} support the technology or infrastructure?",
        "entity_role": "How is {e2} involved in this story?",
        "sports_teams": "Which teams or players were involved, and what was the outcome?",
        "sports_impl": "What are the tournament or season implications?",
        "politics_policy": "What policy or decision was announced, and who is affected?",
        "politics_next": "What could happen next as a result?",
        "tech_how": "What technology is being introduced, and how does it work?",
        "tech_impl": "What are the practical implications of this technology?",
        "biz_impact": "What is the business or market impact?",
        "env_benefits": "What measurable environmental benefits or limitations are reported?",
        "key_details": "What key figures, dates, or details are reported?",
        "future_topic": "What could this mean for the future of {topic}?",
    },
    "ta": {
        "announce_entity": "{e1} என்ன அறிவித்துள்ளது?",
    "ev_delivery_what": "{e1} மின்சார டெலிவரி வேன் என்றால் என்ன?",
    "ev_charging_how": "இதன் பேட்டரி மற்றும் சார்ஜிங் அமைப்பு எப்படி செயல்படுகிறது?",
    "ev_diesel_cmp": "டீசல் டெலிவரி வேனிலிருந்து இது எப்படி வேறுபடுகிறது?",
    "ev_challenges": "டெலிவரி வாகனங்களை மின்சார வாகனங்களாக மாற்றுவதில் உள்ள சவால்கள் என்ன?",
        "happened_entity": "{e1} தொடர்பாக என்ன நடந்தது?",
        "main_dev": "இந்தச் செய்தியின் முக்கிய வளர்ச்சி என்ன?",
        "ev_env": "இது சுற்றுச்சூழல் பாதிப்பை எவ்வாறு குறைக்கும்?",
        "entity_tech": "தொழில்நுட்பம் அல்லது உள்கட்டமைப்பில் {e2} எவ்வாறு உதவுகிறது?",
        "entity_role": "இந்தச் செய்தியில் {e2} எவ்வாறு தொடர்புடையது?",
        "sports_teams": "எந்த அணிகள் அல்லது வீரர்கள் பங்கேற்றனர், முடிவு என்ன?",
        "sports_impl": "போட்டி அல்லது தொடர் மீதான தாக்கம் என்ன?",
        "politics_policy": "எந்த கொள்கை அல்லது முடிவு அறிவிக்கப்பட்டது, இதனால் யார் பாதிக்கப்படுகிறார்கள்?",
        "politics_next": "இதன் விளைவாக அடுத்து என்ன நடக்கக்கூடும்?",
        "tech_how": "எந்தத் தொழில்நுட்பம் அறிமுகப்படுத்தப்படுகிறது, அது எப்படி செயல்படுகிறது?",
        "tech_impl": "இந்தத் தொழில்நுட்பத்தின் நடைமுறைத் தாக்கங்கள் என்ன?",
        "biz_impact": "வணிகம் அல்லது சந்தை மீதான தாக்கம் என்ன?",
        "env_benefits": "அறிவிக்கப்பட்ட சுற்றுச்சூழல் நன்மைகள் அல்லது வரம்புகள் என்ன?",
        "key_details": "இந்தக் கட்டுரையில் கூறப்பட்டுள்ள முக்கிய எண்கள் மற்றும் விவரங்கள் என்ன?",
        "future_topic": "{topic} எதிர்காலத்திற்கு இது என்ன அர்த்தம் தரக்கூடும்?",
    },
    "hi": {
        "announce_entity": "{e1} ने ठीक-ठीक क्या घोषणा की है?",
    "ev_delivery_what": "{e1} इलेक्ट्रिक डिलीवरी वैन क्या है?",
    "ev_charging_how": "इसकी बैटरी और चार्जिंग सिस्टम कैसे काम करते हैं?",
    "ev_diesel_cmp": "यह डीज़ल डिलीवरी वैन से कैसे अलग है?",
    "ev_challenges": "डिलीवरी फ्लीट को इलेक्ट्रिक वाहनों में बदलने की क्या चुनौतियाँ हैं?",
        "happened_entity": "{e1} से जुड़े मामले में क्या हुआ?",
        "main_dev": "इस खबर का मुख्य घटनाक्रम क्या है?",
        "ev_env": "इससे पर्यावरणीय प्रभाव को कैसे कम किया जा सकता है?",
        "entity_tech": "तकनीक या बुनियादी ढांचे में {e2} किस तरह सहयोग करता है?",
        "entity_role": "इस खबर में {e2} की क्या भूमिका है?",
        "sports_teams": "कौन-सी टीमें या खिलाड़ी शामिल थे और परिणाम क्या रहा?",
        "sports_impl": "टूर्नामेंट या सीज़न पर इसके क्या असर हो सकते हैं?",
        "politics_policy": "किस नीति या निर्णय की घोषणा हुई है और इससे कौन प्रभावित होगा?",
        "politics_next": "इसके परिणामस्वरूप आगे क्या हो सकता है?",
        "tech_how": "कौन-सी तकनीक पेश की जा रही है और यह कैसे काम करती है?",
        "tech_impl": "इस तकनीक के व्यावहारिक प्रभाव क्या हैं?",
        "biz_impact": "इस पर व्यापार या बाज़ार का क्या असर पड़ेगा?",
        "env_benefits": "इसमें कौन-से पर्यावरणीय लाभ या सीमाएँ बताई गई हैं?",
        "key_details": "इस रिपोर्ट में कौन-से मुख्य आंकड़े और विवरण दिए गए हैं?",
        "future_topic": "{topic} के भविष्य के लिए इसका क्या अर्थ हो सकता है?",
    },
    "ru": {
        "announce_entity": "Что именно объявляет {e1}?",
    "ev_delivery_what": "Что такое электрический фургон {e1}?",
    "ev_charging_how": "Как работают его аккумулятор и система зарядки?",
    "ev_diesel_cmp": "Чем он отличается от дизельного фургона доставки?",
    "ev_challenges": "С какими трудностями связан перевод автопарка доставки на электромобили?",
        "happened_entity": "Что произошло с участием {e1}?",
        "main_dev": "В чём главное событие этой новости?",
        "ev_env": "Как это может снизить воздействие на окружающую среду?",
        "entity_tech": "Как {e2} поддерживает технологию или инфраструктуру?",
        "entity_role": "Какую роль {e2} играет в этой истории?",
        "sports_teams": "Какие команды или игроки участвовали и каков результат?",
        "sports_impl": "Каковы последствия для турнира или сезона?",
        "politics_policy": "Какое решение или политика объявлены и кого они затрагивают?",
        "politics_next": "Что может произойти дальше в результате этого?",
        "tech_how": "Какая технология внедряется и как она работает?",
        "tech_impl": "Каковы практические последствия этой технологии?",
        "biz_impact": "Каково влияние на бизнес или рынок?",
        "env_benefits": "Какие измеримые экологические преимущества или ограничения указаны?",
        "key_details": "Какие ключевые цифры, даты или факты приводятся в статье?",
        "future_topic": "Что это может означать для будущего сферы «{topic}»?",
    },
    "ar": {
        "announce_entity": "ما الذي أعلنته {e1} تحديداً؟",
    "ev_delivery_what": "ما هي شاحنة التوصيل الكهربائية {e1}؟",
    "ev_charging_how": "كيف يعمل نظام البطارية والشحن فيها؟",
    "ev_diesel_cmp": "كيف تختلف عن شاحنة التوصيل التي تعمل بالديزل؟",
    "ev_challenges": "ما تحديات تحويل أسطول توصيل كامل إلى مركبات كهربائية؟",
        "happened_entity": "ماذا حدث بمشاركة {e1}؟",
        "main_dev": "ما التطور الرئيسي في هذا الخبر؟",
        "ev_env": "كيف يمكن أن يقلل ذلك من الأثر البيئي؟",
        "entity_tech": "كيف تدعم {e2} التكنولوجيا أو البنية التحتية؟",
        "entity_role": "ما دور {e2} في هذه القصة؟",
        "sports_teams": "ما الفرق أو اللاعبون المشاركون وما النتيجة؟",
        "sports_impl": "ما تداعيات ذلك على البطولة أو الموسم؟",
        "politics_policy": "ما السياسة أو القرار المعلن ومن يتأثر به؟",
        "politics_next": "ماذا يمكن أن يحدث بعد ذلك نتيجة لذلك؟",
        "tech_how": "ما التكنولوجيا المطروحة وكيف تعمل؟",
        "tech_impl": "ما الآثار العملية لهذه التكنولوجيا؟",
        "biz_impact": "ما الأثر التجاري أو السوقي لهذا الحدث؟",
        "env_benefits": "ما الفوائد البيئية أو القيود المذكورة في التقرير؟",
        "key_details": "ما الأرقام والتفاصيل الرئيسية الواردة في المقال؟",
        "future_topic": "ماذا قد يعني هذا لمستقبل {topic}؟",
    },
    "ml": {
        "announce_entity": "{e1} കൃത്യമായി എന്താണ് പ്രഖ്യാപിക്കുന്നത്?",
    "ev_delivery_what": "{e1} ഇലക്ട്രിക് ഡെലിവറി വാൻ എന്താണ്?",
    "ev_charging_how": "ഇതിന്റെ ബാറ്ററിയും ചാർജിംഗ് സംവിധാനവും എങ്ങനെയാണ് പ്രവർത്തിക്കുന്നത്?",
    "ev_diesel_cmp": "ഡീസൽ ഡെലിവറി വാനിൽ നിന്ന് ഇത് എങ്ങനെ വ്യത്യാസപ്പെട്ടിരിക്കുന്നു?",
    "ev_challenges": "ഒരു ഡെലിവറി ഫ്ലീറ്റിനെ ഇലക്ട്രിക് വാഹനങ്ങളിലേക്ക് മാറ്റുന്നതിലെ വെല്ലുവിളികൾ എന്തൊക്കെയാണ്?",
        "happened_entity": "{e1} ഉൾപ്പെട്ട സംഭവത്തിൽ എന്താണ് ഉണ്ടായത്?",
        "main_dev": "ഈ വാർത്തയിലെ പ്രധാന സംഭവവികാസം എന്താണ്?",
        "ev_env": "ഇത് പരിസ്ഥിതി ആഘാതം കുറയ്ക്കാൻ എങ്ങനെ സഹായിക്കും?",
        "entity_tech": "സാങ്കേതികവിദ്യയിലോ അടിസ്ഥാന സൗകര്യങ്ങളിലോ {e2} എങ്ങനെ പിന്തുണ നൽകുന്നു?",
        "entity_role": "ഈ വാർത്തയിൽ {e2} എങ്ങനെ ബന്ധപ്പെട്ടിരിക്കുന്നു?",
        "sports_teams": "ഏതൊക്കെ ടീമുകളോ താരങ്ങളോ പങ്കെടുത്തു, ഫലം എന്തായിരുന്നു?",
        "sports_impl": "ടൂർണമെന്റിനോ സീസണിനോ ഇതിലുള്ള പ്രത്യാഘാതങ്ങൾ എന്താണ്?",
        "politics_policy": "ഏത് നയം അല്ലെങ്കിൽ തീരുമാനമാണ് പ്രഖ്യാപിച്ചത്, ഇത് ആരെയൊക്കെ ബാധിക്കും?",
        "politics_next": "ഇതിന്റെ ഫലമായി അടുത്തതായി എന്ത് സംഭവിക്കാം?",
        "tech_how": "ഏത് സാങ്കേതികവിദ്യയാണ് അവതരിപ്പിക്കുന്നത്, അത് എങ്ങനെ പ്രവർത്തിക്കുന്നു?",
        "tech_impl": "ഈ സാങ്കേതികവിദ്യയുടെ പ്രായോഗിക പ്രത്യാഘാതങ്ങൾ എന്താണ്?",
        "biz_impact": "ബിസിനസ്സിലും വിപണിയിലും ഇതിന്റെ സ്വാധീനം എന്താണ്?",
        "env_benefits": "റിപ്പോർട്ട് ചെയ്ത പരിസ്ഥിതി നേട്ടങ്ങളോ പരിമിതികളോ എന്തൊക്കെയാണ്?",
        "key_details": "ഈ ലേഖനത്തിൽ പറയുന്ന പ്രധാന കണക്കുകളും വിശദാംശങ്ങളും എന്താണ്?",
        "future_topic": "{topic} ഭാവിക്ക് ഇത് എന്താണ് അർത്ഥമാക്കുന്നത്?",
    },
}

_TOPIC_LABEL_BY_LANG: dict[str, dict[str, str]] = {
    "en": {
        "ev_delivery": "electric delivery",
        "ev": "electric vehicles",
        "sports": "this competition",
        "politics": "public policy",
        "tech": "this technology",
        "business": "the industry",
        "environment": "climate and sustainability",
        "health": "healthcare",
        "science": "scientific research",
        "default": "this sector",
    },
    "ta": {
        "ev_delivery": "மின்சார விநியோகத்தின்",
        "ev": "மின்சார வாகனங்களின்",
        "sports": "இந்தப் போட்டியின்",
        "politics": "பொதுக் கொள்கையின்",
        "tech": "இந்தத் தொழில்நுட்பத்தின்",
        "business": "தொழில்துறையின்",
        "environment": "சுற்றுச்சூழல் நிலைத்தன்மையின்",
        "health": "மருத்துவத் துறையின்",
        "science": "அறிவியல் ஆய்வின்",
        "default": "இந்தத் துறையின்",
    },
    "hi": {
        "ev_delivery": "इलेक्ट्रिक डिलीवरी",
        "ev": "इलेक्ट्रिक वाहनों",
        "sports": "इस प्रतियोगिता",
        "politics": "सार्वजनिक नीति",
        "tech": "इस तकनीक",
        "business": "उद्योग",
        "environment": "जलवायु और स्थिरता",
        "health": "स्वास्थ्य सेवा",
        "science": "वैज्ञानिक अनुसंधान",
        "default": "इस क्षेत्र",
    },
    "ru": {
        "ev_delivery": "электрической доставки",
        "ev": "электромобилей",
        "sports": "этого турнира",
        "politics": "государственной политики",
        "tech": "этой технологии",
        "business": "отрасли",
        "environment": "экологии и устойчивого развития",
        "health": "здравоохранения",
        "science": "научных исследований",
        "default": "этой сферы",
    },
    "ar": {
        "ev_delivery": "التوصيل الكهربائي",
        "ev": "المركبات الكهربائية",
        "sports": "هذه المنافسة",
        "politics": "السياسة العامة",
        "tech": "هذه التكنولوجيا",
        "business": "هذا القطاع",
        "environment": "الاستدامة البيئية",
        "health": "الرعاية الصحية",
        "science": "البحث العلمي",
        "default": "هذا المجال",
    },
    "ml": {
        "ev_delivery": "ഇലക്ട്രിക് ഡെലിവറിയുടെ",
        "ev": "ഇലക്ട്രിക് വാഹനങ്ങളുടെ",
        "sports": "ഈ മത്സരത്തിന്റെ",
        "politics": "പൊതുനയത്തിന്റെ",
        "tech": "ഈ സാങ്കേതികവിദ്യയുടെ",
        "business": "വ്യവസായത്തിന്റെ",
        "environment": "പരിസ്ഥിതി സുസ്ഥിരതയുടെ",
        "health": "ആരോഗ്യമേഖലയുടെ",
        "science": "ശാസ്ത്ര ഗവേഷണത്തിന്റെ",
        "default": "ഈ മേഖലയുടെ",
    },
}


def _extract_article_entities(article: GlobalNewsArticle) -> list[str]:
    """Extract clean named entities from English headline + summary without external LLM calls."""
    text = f"{article.headline or ''}. {article.nova_summary or ''}"
    publisher_lower = (article.source_name or "").strip().lower()
    country_lower = (article.country_name or "").strip().lower()
    known_countries = {c.get("name", "").strip().lower() for c in COUNTRY_BY_CODE.values() if c.get("name")}
    candidates = re.findall(r"\b([A-Z][A-Za-z0-9\u00C0-\u024F'\-]+(?:\s+[A-Z][A-Za-z0-9\u00C0-\u024F'\-]+){0,2})\b", text)
    entities: list[str] = []
    seen: set[str] = set()
    for raw in candidates:
        ent = raw.strip(".,:;!?\"'()")
        low = ent.lower()
        if (
            len(ent) < 2
            or low in _SUGGESTION_STOPWORDS
            or low == publisher_lower
            or low == country_lower
            or low in known_countries
            or low in seen
            or all(w.lower() in _SUGGESTION_STOPWORDS for w in ent.split())
        ):
            continue
        seen.add(low)
        entities.append(ent)
        if len(entities) >= 6:
            break
    return entities


def generate_article_suggested_questions(
    article: GlobalNewsArticle,
    lang: str = "en",
    display_headline: str = "",
    display_summary: str = "",
) -> list[str]:
    """Generate 4 context-aware suggested questions grounded in article metadata/content in `lang`."""
    target_lang = (lang or "en").strip().lower()
    if target_lang not in _ASK_QUESTION_TEMPLATES:
        target_lang = "en"
    tpl = _ASK_QUESTION_TEMPLATES[target_lang]
    topic_map = _TOPIC_LABEL_BY_LANG.get(target_lang, _TOPIC_LABEL_BY_LANG["en"])

    blob = f" {article.headline} {article.nova_summary} {article.category} {article.subcategory} ".lower()
    cat = (article.category or "").strip().lower()
    entities = _extract_article_entities(article)
    e1 = entities[0] if len(entities) >= 1 else ""
    e2 = entities[1] if len(entities) >= 2 else ""

    is_ev_delivery = ("electric" in blob or "ev" in blob) and ("van" in blob or "delivery" in blob or "fleet" in blob)
    is_ev = is_ev_delivery or ("electric vehicle" in blob or "charging" in blob or "battery" in blob)
    is_sports = cat in ("sports", "football") or any(k in blob for k in ("match", "cup", "league", "qualifier", "tournament", "goal", "wicket"))
    is_politics = cat in ("politics", "defence", "crime_law") or any(k in blob for k in ("policy", "minister", "parliament", "election", "court", "law", "bill"))
    is_tech = cat in ("technology", "gaming", "automobiles") or any(k in blob for k in ("ai ", "artificial intelligence", "software", "robot", "cyber", "charging", "technology"))
    is_env = cat in ("environment", "weather", "agriculture") or any(k in blob for k in ("climate", "emissions", "carbon", "green", "environmental", "renewable", "solar"))
    is_biz = cat == "business" or any(k in blob for k in ("company", "companies", "market", "revenue", "investment", "startup", "fleet", "announc"))

    if is_ev_delivery:
        topic_key = "ev_delivery"
    elif is_ev:
        topic_key = "ev"
    elif is_sports:
        topic_key = "sports"
    elif is_politics:
        topic_key = "politics"
    elif is_tech:
        topic_key = "tech"
    elif is_env:
        topic_key = "environment"
    elif is_biz:
        topic_key = "business"
    elif cat == "health":
        topic_key = "health"
    elif cat == "science":
        topic_key = "science"
    else:
        topic_key = "default"
    topic_label = topic_map.get(topic_key, topic_map["default"])

    questions: list[str] = []

    if is_ev_delivery:
        vehicle_brand = e2 or e1 or "commercial"
        partner_entity = entities[2] if len(entities) >= 3 else (e2 if e2 and e2 != vehicle_brand else "")
        questions.append(tpl["ev_delivery_what"].format(e1=vehicle_brand))
        questions.append(tpl["ev_charging_how"])
        if partner_entity:
            questions.append(tpl["entity_role"].format(e2=partner_entity))
        else:
            questions.append(tpl["ev_env"])
        questions.append(tpl["ev_diesel_cmp"])
    else:
        # Q1: Main development / announcement
        if e1 and any(k in blob for k in ("announc", "launch", "unveil", "roll out", "rolls out", "introduc", "goes green", "plan")):
            questions.append(tpl["announce_entity"].format(e1=e1))
        elif e1:
            questions.append(tpl["happened_entity"].format(e1=e1))
        else:
            questions.append(tpl["main_dev"])

        # Q2: Environmental / Sports / Policy / Tech angle
        if is_ev or is_env:
            questions.append(tpl["ev_env"])
        elif is_sports:
            questions.append(tpl["sports_teams"])
        elif is_politics:
            questions.append(tpl["politics_policy"])
        elif is_tech:
            questions.append(tpl["tech_how"])
        elif is_biz:
            questions.append(tpl["biz_impact"])
        else:
            questions.append(tpl["key_details"])

        # Q3: Secondary entity / infrastructure / deeper mechanism
        if e2 and (is_ev or is_tech or "charging" in blob or "infrastructure" in blob or "partner" in blob or "support" in blob):
            questions.append(tpl["entity_tech"].format(e2=e2))
        elif e2:
            questions.append(tpl["entity_role"].format(e2=e2))
        elif is_sports:
            questions.append(tpl["sports_impl"])
        elif is_politics:
            questions.append(tpl["politics_next"])
        elif is_tech:
            questions.append(tpl["tech_impl"])
        elif is_env:
            questions.append(tpl["env_benefits"])
        else:
            questions.append(tpl["key_details"])

        # Q4: Wider implications / future outlook
        questions.append(tpl["future_topic"].format(topic=topic_label))

    deduped: list[str] = []
    seen_q: set[str] = set()
    for q in questions:
        qn = q.strip()
        if qn and qn.lower() not in seen_q:
            seen_q.add(qn.lower())
            deduped.append(qn)
    return deduped[:4]


def _classify_article_question(question: str, history: list[dict] | None = None) -> tuple[str, str]:
    """Classify question intent and resolve pronoun follow-ups against prior conversation history."""
    ql = (question or "").strip().lower()
    resolved_subject = ""
    if isinstance(history, list) and history:
        last_turn = history[-1] if isinstance(history[-1], dict) else {}
        prev_q = str(last_turn.get("question", "")).strip()
        if prev_q:
            resolved_subject = prev_q

    is_pronoun_followup = bool(
        re.search(r"\b(it|its|they|them|their|this|that|these|those)\b", ql)
        and resolved_subject
        and len(ql.split()) <= 12
    )

    if any(k in ql for k in ("different from", "difference", "compare", "comparison", "versus", " vs ", "better than", "worse than")):
        intent = "comparison"
    elif any(k in ql for k in ("environment", "green", "emission", "carbon", "climate", "pollution", "sustainable", "sustainability")):
        intent = "environmental_impact"
    elif any(k in ql for k in ("how does", "how do", "how is it", "work", "operate", "mechanism", "charging", "battery", "infrastructure")):
        intent = "how_it_works"
    elif any(k in ql for k in ("limitation", "challenge", "disadvantage", "drawback", "risk", "downside", "benefit", "advantage", "pros", "cons")):
        intent = "benefits_limitations"
    elif any(k in ql for k in ("business", "cost", "market", "industry", "revenue", "fleet", "economic", "profit", "price")):
        intent = "business_implications"
    elif any(k in ql for k in ("future", "next", "long-term", "long term", "outlook", "implication", "mean for")):
        intent = "future_implications"
    elif any(k in ql for k in ("what is ", "what are ", "define ", "explain ", "meaning of", "role does", "who is ")):
        intent = "definition"
    elif is_pronoun_followup:
        intent = "follow_up"
    else:
        intent = "news_explanation"

    return intent, resolved_subject


def _fetch_wikipedia_reference(query: str) -> dict | None:
    """Fetch a single concise, cached Wikipedia summary for grounded conceptual explanation."""
    q_norm = re.sub(r"\s+", " ", (query or "").strip())
    if not q_norm or len(q_norm) < 2:
        return None
    cache_key = f"nova_pulse:wiki_rag:{hashlib.sha256(q_norm.lower().encode('utf-8')).hexdigest()[:16]}:v1"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached or None

    headers = {"User-Agent": "NOVA-AI-Pulse/1.0 (news-learning-assistant)"}
    try:
        search_resp = requests.get(
            "https://en.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "list": "search",
                "srsearch": q_norm,
                "format": "json",
                "srlimit": 2,
            },
            headers=headers,
            timeout=4,
        )
        if not search_resp.ok:
            cache.set(cache_key, {}, 1800)
            return None
        hits = search_resp.json().get("query", {}).get("search", [])
        if not hits:
            cache.set(cache_key, {}, 1800)
            return None
        title = hits[0].get("title", "").strip()
        if not title:
            cache.set(cache_key, {}, 1800)
            return None
        slug = urllib.parse.quote(title.replace(" ", "_"))
        sum_resp = requests.get(
            f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug}",
            headers=headers,
            timeout=4,
        )
        if not sum_resp.ok:
            cache.set(cache_key, {}, 1800)
            return None
        data = sum_resp.json()
        extract = sanitize_text(data.get("extract", ""), max_len=450)
        page_url = (
            data.get("content_urls", {}).get("desktop", {}).get("page")
            or f"https://en.wikipedia.org/wiki/{slug}"
        )
        if not extract:
            cache.set(cache_key, {}, 1800)
            return None
        ref = {
            "name": f"Wikipedia — {title}",
            "url": page_url,
            "source_type": "Encyclopedic Reference",
            "excerpt": extract,
        }
        cache.set(cache_key, ref, 86400)
        return ref
    except Exception:
        return None


def _retrieve_supporting_knowledge(
    article: GlobalNewsArticle,
    question: str,
    intent: str,
    resolved_subject: str = "",
) -> list[dict]:
    """Selectively retrieve external encyclopedic context only when the question needs conceptual/technical depth."""
    if intent == "news_explanation":
        # Pure news-who/what/where questions can be answered directly from the article unless asking about a specific entity
        if not any(k in question.lower() for k in ("role", "who is", "what is", "explain")):
            return []

    combined = f"{question} {resolved_subject} {article.headline} {article.nova_summary}".lower()
    queries: list[str] = []

    # Prioritize explicit entities mentioned in the question
    entities = _extract_article_entities(article)
    for ent in entities:
        if ent.lower() in question.lower() or ent.lower() in resolved_subject.lower():
            if "foton" in ent.lower():
                queries.append("Foton Motor")
            elif "zenob" in ent.lower():
                queries.append("Zenobē")
            else:
                queries.append(ent)

    if any(k in combined for k in ("electric", "ev", "box van", "delivery van", "battery electric")):
        if any(k in combined for k in ("battery", "charge", "charging", "system", "work")):
            queries.append("Battery electric vehicle")
            queries.append("Charging station")
        elif intent == "comparison" or "diesel" in combined:
            queries.append("Battery electric vehicle")
            queries.append("Diesel engine")
        elif "van" in combined or "delivery" in combined:
            queries.append("Electric truck")
    elif intent in ("technical_explanation", "how_it_works", "definition", "comparison"):
        # Fallback: search Wikipedia for the top non-country entity or key noun phrase from the question
        if not queries and entities:
            queries.append(entities[0])

    # Deduplicate queries and limit to 2 fast cached lookups
    refs: list[dict] = []
    seen_urls: set[str] = set()
    for q in queries[:2]:
        ref = _fetch_wikipedia_reference(q)
        if ref and ref["url"] not in seen_urls:
            seen_urls.add(ref["url"])
            refs.append(ref)
    return refs


def _build_explanatory_fallback(
    article: GlobalNewsArticle,
    question: str,
    intent: str,
    resolved_subject: str,
    supporting_sources: list[dict],
    related_notes: list[str],
    target_lang: str,
) -> str:
    """Synthesize a structured 3-level educational answer grounded in article facts + retrieved references."""
    ql = question.lower()
    primary_summary = sanitize_text(article.nova_summary or "", max_len=1500)
    combined_ctx = f"{article.headline} {primary_summary} {resolved_subject}".lower()

    # Check if the question asks for a completely unrelated/unsupported detail
    article_blob = f"{article.headline} {primary_summary} {article.source_name} {article.country_name}".lower()
    q_tokens = [
        tok for tok in re.findall(r"[a-z0-9]{4,}", ql)
        if tok not in _SUGGESTION_STOPWORDS
        and tok not in {
            "what", "when", "where", "which", "whom", "whose", "does", "mean", "about", "this",
            "article", "story", "report", "news", "explain", "could", "there", "their", "future",
            "impact", "work", "works", "different", "from", "compare", "benefits", "limitations",
            "challenges", "switching", "role", "play", "battery", "charging", "system", "environmental",
            "diesel", "electric", "delivery", "vehicle", "vehicles", "fleet", "announcing", "exactly",
        }
    ]
    if q_tokens and sum(1 for tok in q_tokens if tok in article_blob) == 0 and not supporting_sources:
        ans = (
            f"Not specified in the article\n"
            f"That specific detail is not reported in {article.source_name}'s article.\n\n"
            f"What {article.source_name} confirms\n"
            f"{primary_summary or article.headline}"
        )
    elif intent == "comparison" and ("diesel" in ql or "diesel" in combined_ctx) and ("electric" in combined_ctx or "van" in combined_ctx):
        ans = (
            "Short answer\n"
            "An electric delivery van replaces a diesel internal combustion engine and fuel tank with an electric traction motor and rechargeable battery pack, eliminating tailpipe emissions while shifting refueling from diesel pumps to depot charging.\n\n"
            "Key differences\n"
            "• Drivetrain & energy: Diesel vans burn fuel in a combustion engine; electric vans draw power from a battery pack to drive an electric motor with instant torque and regenerative braking.\n"
            "• Emissions & urban operation: Electric vans produce zero tailpipe emissions and much lower noise, whereas diesel vans emit CO₂, NOx, and particulates.\n"
            "• Maintenance & fueling: Electric drivetrains have fewer moving wear parts (no oil changes or exhaust after-treatment), while diesel vans refuel faster on long highway routes.\n\n"
            f"In this story ({article.source_name})\n"
            f"{primary_summary}\n"
            "Note: The article does not specify exact battery capacity (kWh), range, or charging speed for these vans."
        )
    elif intent in ("how_it_works", "technical_explanation") and any(k in combined_ctx for k in ("electric", "battery", "charging", "van", "ev")):
        wiki_snippet = supporting_sources[0]["excerpt"] if supporting_sources else ""
        ans = (
            "Short answer\n"
            "Electric delivery vans store electricity in an onboard high-voltage battery pack and convert it into motion via an electric motor, recharging between routes at depot charging stations.\n\n"
            "How it works\n"
            "• Power & propulsion: The battery supplies DC power through an inverter to an electric motor, which drives the wheels smoothly without a multi-speed gearbox.\n"
            "• Regenerative braking: During stop-and-go urban deliveries, slowing down turns the motor into a generator that feeds energy back into the battery.\n"
            "• Depot charging: Vans plug into dedicated AC or DC chargers at distribution hubs overnight or between shifts, managed by charging software to balance grid load.\n"
            + (f"\nSupporting technical context\n{wiki_snippet}\n" if wiki_snippet else "")
            + f"\nIn this story ({article.source_name})\n"
            + f"{primary_summary}\n"
            + "Note: Exact battery chemistry, kWh capacity, and charger power ratings are not specified in the article."
        )
    elif intent == "benefits_limitations" and any(k in combined_ctx for k in ("electric", "van", "fleet", "ev")):
        ans = (
            "Short answer\n"
            "Switching a commercial delivery fleet to electric vehicles lowers tailpipe emissions and per-kilometer energy/maintenance costs, but introduces higher upfront vehicle costs, depot grid-upgrade needs, and charging-time scheduling.\n\n"
            "Key benefits\n"
            "• Zero tailpipe emissions and quieter operation in urban neighborhoods.\n"
            "• Lower routine maintenance (fewer moving drivetrain parts, regenerative braking reduces brake wear).\n"
            "• Predictable overnight depot charging for fixed last-mile routes.\n\n"
            "Key limitations & challenges\n"
            "• Upfront vehicle and charging-infrastructure investment.\n"
            "• Grid connection capacity and smart load management at depots.\n"
            "• Payload and range trade-offs depending on route length, terrain, and refrigeration loads.\n\n"
            f"In this story ({article.source_name})\n"
            f"{primary_summary}"
        )
    elif intent == "environmental_impact":
        ans = (
            "Short answer\n"
            "Replacing fossil-fuel vehicles with electric or lower-emission alternatives cuts direct tailpipe greenhouse gases and local air pollutants (NOx and fine particulates), with total lifecycle savings depending on how clean the local electricity grid is.\n\n"
            "Why it matters\n"
            "Last-mile urban delivery involves frequent idling, braking, and short trips where combustion engines are least efficient—making urban delivery fleets prime candidates for electrification.\n\n"
            f"Confirmed in {article.source_name}\n"
            f"{primary_summary}"
        )
    elif intent in ("definition", "follow_up") and ("role" in ql or "involved" in ql):
        # Extract the specific sentence(s) mentioning the asked entity from the article
        ent_tokens = [t for t in re.findall(r"[a-z0-9]{4,}", ql) if t not in {"what", "role", "does", "play", "involved", "story", "this", "article"}]
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", primary_summary) if s.strip()]
        matched_sents = [s for s in sentences if any(tok[:5] in s.lower() for tok in ent_tokens)]
        if matched_sents:
            ans = (
                "Short answer\n"
                + " ".join(matched_sents)
                + f"\n\nContext in {article.source_name}'s report\n"
                + f"{primary_summary}"
            )
        elif supporting_sources:
            ans = (
                "Short answer\n"
                f"{supporting_sources[0]['excerpt']}\n\n"
                f"How it connects to this story ({article.source_name})\n"
                f"{primary_summary}"
            )
        else:
            ans = f"In {article.source_name}'s report\n{primary_summary}"
    elif intent in ("definition", "follow_up") and supporting_sources:
        top_ref = supporting_sources[0]
        ans = (
            "Short answer\n"
            f"{top_ref['excerpt']}\n\n"
            f"How it connects to this story ({article.source_name})\n"
            f"{primary_summary}"
        )
    elif intent in ("business_implications", "future_implications"):
        ans = (
            "Short answer\n"
            "Beyond the immediate announcement, moves like this reflect how major operators are locking in long-term operating-cost predictability, infrastructure partnerships, and decarbonization targets.\n\n"
            f"Confirmed in {article.source_name}\n"
            f"{primary_summary}\n\n"
            "Broader implications\n"
            "• Fleet operators increasingly rely on specialized charging/energy partners rather than building depot power systems alone.\n"
            "• Scaling commercial deployments helps lower per-unit costs and proves reliability for wider industry adoption."
        )
    else:
        # Level 1 structured news explanation (not a blind copy-paste)
        ans = (
            "Key takeaway\n"
            f"{article.headline} — reported by {article.source_name} ({article.country_name}).\n\n"
            "What happened\n"
            f"{primary_summary}"
        )
        if related_notes:
            ans += "\n\nAdditional publisher context\n" + "\n".join(related_notes[:2])

    if target_lang and target_lang != "en":
        try:
            translated = _gtx_translate_text(ans[:1800], "en", target_lang)
            if translated:
                return translated
        except Exception:
            pass
    return ans


def ask_nova_ai_about_article(
    article: GlobalNewsArticle,
    question: str,
    lang: str = "en",
    history: list[dict] | None = None,
) -> dict:
    """Answer user questions as a 3-level grounded article learning assistant (RAG + multi-turn + attribution)."""
    q_clean = sanitize_text(question, max_len=400)
    if not q_clean:
        return {"answer": "Please enter a question about this story.", "grounded": True}

    target_lang = (lang or "en").strip().lower()
    lang_name = LANGUAGE_BY_CODE.get(target_lang, {}).get("name", "English")
    intent, resolved_subject = _classify_article_question(q_clean, history)

    # Gather optional distinct-publisher cluster context (explicitly attributed)
    related_notes: list[str] = []
    related_sources_used: list[str] = []
    if article.cluster_id:
        siblings = (
            GlobalNewsArticle.objects.filter(cluster_id=article.cluster_id)
            .exclude(id=article.id)
            .order_by("-published_at")[:3]
        )
        seen_pubs = {(article.source_name or "").strip().lower()}
        for sib in siblings:
            pub_low = (sib.source_name or "").strip().lower()
            if pub_low and pub_low not in seen_pubs and sib.nova_summary:
                seen_pubs.add(pub_low)
                related_sources_used.append(sib.source_name)
                related_notes.append(f"- {sib.source_name}: {sib.headline} — {sib.nova_summary}")

    # Selective RAG retrieval only when conceptual/technical background is needed
    supporting_sources = _retrieve_supporting_knowledge(article, q_clean, intent, resolved_subject)

    history_lines: list[str] = []
    if isinstance(history, list):
        for turn in history[-4:]:
            if isinstance(turn, dict):
                hq = sanitize_text(str(turn.get("question", "")), max_len=200)
                ha = sanitize_text(str(turn.get("answer", "")), max_len=400)
                if hq and ha:
                    history_lines.append(f"User: {hq}\nNOVA AI: {ha}")

    primary_summary = sanitize_text(article.nova_summary or "", max_len=1500)

    api_key = credential_manager.get_api_key("GEMINI_API_KEY")
    cooldown_key = "nova_pulse:ask_gemini_cooldown"
    if api_key and not cache.get(cooldown_key):
        try:
            model = os.environ.get("GEMINI_MODEL", "gemini-flash-lite-latest")
            endpoint = (
                "https://generativelanguage.googleapis.com/v1beta/models/"
                f"{model}:generateContent?key={api_key}"
            )
            supporting_block = ""
            if supporting_sources:
                supporting_block = (
                    "\nRetrieved Supporting Reference Knowledge (clearly distinguish from article-confirmed facts):\n"
                    + "\n".join(f"- {s['name']} ({s['url']}): {s['excerpt']}" for s in supporting_sources)
                    + "\n"
                )
            prompt = (
                f"You are NOVA AI, an intelligent news learning assistant (like ChatGPT grounded in news). "
                f"Answer the user's question in {lang_name} ({target_lang}).\n"
                f"Detected Question Intent: {intent}\n"
                + (f"Resolved Follow-up Topic: {resolved_subject}\n" if resolved_subject else "")
                + "Teaching & Grounding Rules:\n"
                "1. Answer the actual question directly first — do NOT merely copy or repeat the article description.\n"
                "2. Use 3 knowledge levels as needed: (a) Article facts confirmed by the report, (b) Clear explanation of underlying concepts/technology/how it works, (c) Real-world implications or comparison.\n"
                "3. Clearly distinguish information confirmed by the article from general/supporting explanations.\n"
                "4. NEVER invent exact technical specifications (battery kWh, chemistry, charging kW, prices, or statistics) not present in the context. If absent, explicitly state that those details are not specified in the article.\n"
                "5. Keep original publisher names untranslated.\n"
                "6. Use short headings or bullet points for technical or multi-part questions.\n\n"
                f"Primary Publisher: {article.source_name}\n"
                f"Published At: {article.published_at.isoformat() if article.published_at else 'Unknown'}\n"
                f"Country/Region: {article.country_name} ({article.region})\n"
                f"Category: {article.topic or article.category} ({article.subcategory})\n"
                f"Headline: {article.headline}\n"
                f"Summary: {primary_summary}\n"
                f"Also reported by: {', '.join(article.also_reported_by or []) or 'None'}\n"
                + (
                    "Additional Related Publisher Coverage (attribute by publisher name if referenced):\n"
                    + "\n".join(related_notes)
                    + "\n"
                    if related_notes
                    else ""
                )
                + supporting_block
                + (
                    "\nPrevious Conversation:\n" + "\n".join(history_lines) + "\n"
                    if history_lines
                    else ""
                )
                + f"\nQuestion: {q_clean}"
            )
            resp = requests.post(
                endpoint,
                json={"contents": [{"parts": [{"text": prompt}]}]},
                timeout=12,
            )
            if resp.status_code == 429:
                cache.set(cooldown_key, True, 300)
            elif resp.ok:
                text = (
                    resp.json()
                    .get("candidates", [{}])[0]
                    .get("content", {})
                    .get("parts", [{}])[0]
                    .get("text", "")
                )
                cleaned = sanitize_text(text, max_len=2000)
                if cleaned:
                    return {
                        "answer": cleaned,
                        "intent": intent,
                        "source_name": article.source_name,
                        "source_url": article.source_url,
                        "headline": article.headline,
                        "related_sources_used": related_sources_used,
                        "supporting_sources": supporting_sources,
                        "grounded": True,
                    }
        except Exception:
            pass

    fallback = _build_explanatory_fallback(
        article=article,
        question=q_clean,
        intent=intent,
        resolved_subject=resolved_subject,
        supporting_sources=supporting_sources,
        related_notes=related_notes,
        target_lang=target_lang,
    )
    return {
        "answer": fallback,
        "intent": intent,
        "source_name": article.source_name,
        "source_url": article.source_url,
        "headline": article.headline,
        "related_sources_used": related_sources_used,
        "supporting_sources": supporting_sources,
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
            "by_language": _build_translation_coverage_by_language(total),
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
    provider_health = credential_manager.get_health_summary()
    latest_pub_obj = GlobalNewsArticle.objects.filter(published_at__lte=now + timedelta(minutes=2)).order_by("-published_at").first()
    latest_ing_obj = GlobalNewsArticle.objects.order_by("-ingested_at").first()
    last_ing_iso = ing_metrics.get("last_successful_ingestion") or (
        latest_ing_obj.ingested_at.isoformat() if latest_ing_obj else None
    )
    ing_age_min = None
    if last_ing_iso:
        try:
            ing_dt = parse_datetime(str(last_ing_iso))
            if ing_dt:
                if ing_dt.tzinfo is None:
                    ing_dt = ing_dt.replace(tzinfo=timezone.utc)
                ing_age_min = max(0.0, (now - ing_dt).total_seconds() / 60.0)
        except Exception:
            ing_age_min = None
    if ing_age_min is None or total_articles == 0:
        freshness_status = "unavailable"
    elif ing_age_min <= 15.0:
        freshness_status = "live"
    elif ing_age_min <= 30.0:
        freshness_status = "delayed"
    else:
        freshness_status = "stale"

    active_providers = sum(1 for v in provider_health.values() if isinstance(v, dict) and v.get("status") == "ok")
    failed_providers = sum(1 for v in provider_health.values() if isinstance(v, dict) and v.get("status") == "error")
    new_articles_added_today = GlobalNewsArticle.objects.filter(ingested_at__gte=today_start).count()

    return {
        "total_articles": total_articles,
        "news_freshness": {
            "status": freshness_status,
            "last_successful_ingestion": last_ing_iso,
            "ingestion_age_minutes": round(ing_age_min, 1) if ing_age_min is not None else None,
            "latest_published_at": latest_pub_obj.published_at.isoformat() if latest_pub_obj else None,
            "articles_fetched_today": articles_today,
            "new_articles_added_today": new_articles_added_today,
            "active_providers": active_providers,
            "failed_providers": failed_providers,
        },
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
        "translation_coverage_by_language": _build_translation_coverage_by_language(total_articles),
    }


def _build_translation_coverage_by_language(total_articles: int) -> list[dict]:
    """Compute actual per-language translation coverage across all 6 supported languages."""
    tr_counts = {
        row["language_code"]: row["cnt"]
        for row in NewsTranslation.objects.filter(
            translation_status="completed",
            translation_version=TRANSLATION_VERSION,
        )
        .values("language_code")
        .annotate(cnt=Count("article_id", distinct=True))
    }
    orig_counts = {
        row["language"]: row["cnt"]
        for row in GlobalNewsArticle.objects.values("language").annotate(cnt=Count("id"))
    }
    rows: list[dict] = []
    for lang_meta in LANGUAGES:
        code = lang_meta["code"]
        if code == "en":
            translated_count = min(total_articles, orig_counts.get("en", 0) + tr_counts.get("en", 0))
        else:
            translated_count = min(total_articles, tr_counts.get(code, 0) + orig_counts.get(code, 0))
        pending_count = max(0, total_articles - translated_count)
        cov_pct = round((translated_count / total_articles) * 100, 1) if total_articles else 0.0
        rows.append({
            "code": code,
            "name": lang_meta["name"],
            "total_articles": total_articles,
            "translated_count": translated_count,
            "pending_count": pending_count,
            "coverage_pct": cov_pct,
        })
    return rows


def backfill_translations_for_languages(
    languages: tuple[str, ...] = ("ta", "ru", "hi", "ar", "ml"),
    batch_size: int = 30,
) -> dict:
    """
    Priority-ordered (P0 breaking -> P1 latest 24h -> P2 trending -> P3 sports -> P4 older)
    batch translation across all GlobalNewsArticle rows for every non-English language.
    """
    now_ref = datetime.now(timezone.utc)
    all_articles = sorted(
        GlobalNewsArticle.objects.all(),
        key=lambda a: _translation_priority_key(a, now_ref),
    )
    results: dict[str, dict] = {}
    for code in languages:
        if code not in LANGUAGE_BY_CODE or code == "en":
            continue
        existing_ids = set(
            str(x)
            for x in NewsTranslation.objects.filter(
                language_code=code,
                translation_status="completed",
                translation_version=TRANSLATION_VERSION,
            ).values_list("article_id", flat=True)
        )
        missing = [a for a in all_articles if str(a.id) not in existing_ids and a.language.lower() != code][:batch_size]
        translated_now = 0
        if missing:
            for i in range(0, len(missing), 10):
                chunk = missing[i : i + 10]
                tr_map = get_or_create_translations(chunk, code, allow_remote=True, max_remote_batch=10)
                translated_now += sum(
                    1 for tr in tr_map.values() if tr and tr.translation_status == "completed"
                )
        results[code] = {
            "already_translated": len(existing_ids),
            "attempted": len(missing),
            "translated": translated_now,
            "remaining": max(0, len(all_articles) - len(existing_ids) - translated_now),
        }
    return results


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
    lang: str = "en",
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
    sports_articles = list(news_qs.order_by("-published_at")[:15])
    transfer_qs = GlobalNewsArticle.objects.filter(category="sports").filter(
        Q(headline__icontains="transfer")
        | Q(headline__icontains="sign")
        | Q(headline__icontains="loan")
        | Q(headline__icontains="contract")
        | Q(headline__icontains="manager")
    ).order_by("-published_at")[:10]
    transfer_articles = list(transfer_qs)
    target_lang = (lang or "en").lower()
    tr_map = {}
    if target_lang in LANGUAGE_BY_CODE and target_lang != "en":
        tr_map = get_or_create_translations(
            sports_articles + transfer_articles,
            target_lang,
            allow_remote=True,
            max_remote_batch=6,
        )

    sports_news = [serialize_article(a, translation=tr_map.get(str(a.id))) for a in sports_articles]
    transfer_news = [
        {
            **serialize_article(a, translation=tr_map.get(str(a.id))),
            "transfer_status": _classify_transfer_label(f"{a.headline} {a.nova_summary}"),
        }
        for a in transfer_articles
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


def get_weather_intelligence(*, region: str = "", severe_only: bool = False, lang: str = "en", user=None) -> dict:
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
    weather_articles = list(GlobalNewsArticle.objects.filter(category="weather").order_by("-published_at")[:12])
    target_lang = (lang or "en").lower()
    tr_map = {}
    if target_lang in LANGUAGE_BY_CODE and target_lang != "en":
        tr_map = get_or_create_translations(weather_articles, target_lang, allow_remote=True, max_remote_batch=4)
    weather_news = [
        serialize_article(a, translation=tr_map.get(str(a.id)))
        for a in weather_articles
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
                "copyright_tag": f"© {v.channel_name} · Official Source",
                "published_at": v.published_at.isoformat(),
            }
            for v in items
        ],
        "total_count": total,
        "has_more": (offset + len(items)) < total,
        "categories": sorted(set(NewsVideo.objects.filter(is_valid=True).values_list("category", flat=True))),
        "video_types": sorted(set(NewsVideo.objects.filter(is_valid=True).values_list("video_type", flat=True))),
        "providers": {
            k: credential_manager.get_health_summary().get(k)
            for k in ("youtube_feeds", "youtube_api")
        },
    }

"""
NEXUS AI PULSE — Multi-Provider News Connectors, SSRF Protection, & Credential/Token Manager.

Security rules:
- All provider API keys are read strictly from environment variables / Django settings.
- Never expose provider credentials or tokens to the frontend.
- Never invent OAuth refresh flows for API-key-only providers (e.g., NewsAPI, Guardian, NYT, ScrapeOps).
- OAuthTokenStore supports server-side encrypted/in-memory token refresh with concurrency lock for OAuth providers.
- All external URLs are validated against SSRF (private/loopback/link-local IPs blocked).
"""

import html
import ipaddress
import json
import logging
import os
import re
import socket
import struct
import threading
import time
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from functools import lru_cache
import requests
from django.core.cache import cache

logger = logging.getLogger(__name__)

REQUEST_TIMEOUT_SECONDS = 8
IMAGE_REQUEST_TIMEOUT = int(os.environ.get("NEWS_IMAGE_TIMEOUT_SECONDS", 5))
MAX_RETRIES = 2


def sanitize_text(raw: str, max_len: int = 1200) -> str:
    """Strip HTML tags/scripts and decode entities safely."""
    if not raw:
        return ""
    text = re.sub(r"<script[^>]*>.*?</script>", " ", raw, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<style[^>]*>.*?</style>", " ", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:max_len]


@lru_cache(maxsize=256)
def _resolve_host_ip(host: str) -> str | None:
    try:
        return socket.gethostbyname(host)
    except Exception:
        return None


def validate_external_url(url: str) -> bool:
    """Validate URL scheme and block SSRF targets (localhost, private/link-local/reserved IPs)."""
    if not url or not isinstance(url, str):
        return False
    try:
        parsed = urllib.parse.urlparse(url.strip())
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            return False
        host = parsed.hostname.lower()
        if host in ("localhost", "127.0.0.1", "0.0.0.0", "::1", "metadata.google.internal"):
            return False
        try:
            ip = ipaddress.ip_address(host)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                return False
        except ValueError:
            resolved = _resolve_host_ip(host)
            if resolved:
                try:
                    ip = ipaddress.ip_address(resolved)
                    if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                        return False
                except ValueError:
                    pass
        return True
    except Exception:
        return False


class ProviderCredentialManager:
    """
    Manages API-key-only provider credentials from environment variables and
    OAuth2 access/refresh tokens with thread-safe refresh locking where supported.
    """

    def __init__(self):
        self._lock = threading.RLock()
        self._oauth_tokens: dict[str, dict] = {}
        self._provider_status: dict[str, dict] = {}

    def get_api_key(self, env_var: str) -> str | None:
        val = (os.environ.get(env_var) or "").strip()
        return val or None

    def record_status(self, provider: str, status: str, detail: str = ""):
        with self._lock:
            self._provider_status[provider] = {
                "status": status,
                "detail": detail,
                "checked_at": datetime.now(timezone.utc).isoformat(),
            }

    def get_health_summary(self) -> dict:
        providers = {
            "gdelt": {"auth_type": "public_api", "configured": True},
            "rss_wire": {"auth_type": "public_rss", "configured": True},
            "espn_sports": {"auth_type": "public_api", "configured": True},
            "open_meteo": {"auth_type": "public_api", "configured": True},
            "youtube_feeds": {"auth_type": "public_rss", "configured": True},
            "newsapi": {"auth_type": "api_key", "configured": bool(self.get_api_key("NEWSAPI_KEY"))},
            "guardian": {"auth_type": "api_key", "configured": bool(self.get_api_key("GUARDIAN_API_KEY"))},
            "nyt": {"auth_type": "api_key", "configured": bool(self.get_api_key("NYT_API_KEY"))},
            "football_data": {"auth_type": "api_key", "configured": bool(self.get_api_key("FOOTBALL_DATA_API_KEY"))},
            "api_football": {"auth_type": "api_key", "configured": bool(self.get_api_key("API_FOOTBALL_KEY"))},
            "openweather": {"auth_type": "api_key", "configured": bool(self.get_api_key("OPENWEATHER_API_KEY"))},
            "youtube_api": {"auth_type": "api_key", "configured": bool(self.get_api_key("YOUTUBE_API_KEY"))},
            "scrapeops": {"auth_type": "api_key_proxy", "configured": bool(self.get_api_key("SCRAPEOPS_API_KEY"))},
            "gemini": {"auth_type": "api_key", "configured": bool(self.get_api_key("GEMINI_API_KEY"))},
        }
        with self._lock:
            for name, info in providers.items():
                if name in self._provider_status:
                    info.update(self._provider_status[name])
                elif info["configured"]:
                    info["status"] = "ready"
                else:
                    info["status"] = "unconfigured"
        return providers

    def get_oauth_access_token(self, provider: str, refresh_fn=None) -> str | None:
        """
        Thread-safe OAuth2 access token retrieval with automatic refresh before expiry
        for OAuth-capable providers. API-key-only providers should use get_api_key().
        """
        with self._lock:
            entry = self._oauth_tokens.get(provider)
            if not entry:
                return None
            expires_at = entry.get("expires_at", 0)
            if time.time() < expires_at - 30:
                return entry.get("access_token")
            refresh_token = entry.get("refresh_token")
            if not refresh_token or not refresh_fn:
                return None
            try:
                new_tokens = refresh_fn(refresh_token)
                self._oauth_tokens[provider] = {
                    "access_token": new_tokens["access_token"],
                    "refresh_token": new_tokens.get("refresh_token", refresh_token),
                    "expires_at": time.time() + int(new_tokens.get("expires_in", 3600)),
                }
                self.record_status(provider, "ready")
                return self._oauth_tokens[provider]["access_token"]
            except Exception as exc:
                logger.warning("OAuth token refresh failed for %s: %s", provider, type(exc).__name__)
                self._oauth_tokens.pop(provider, None)
                self.record_status(provider, "auth_failed", "OAuth refresh failed or revoked")
                return None


credential_manager = ProviderCredentialManager()


def _request_with_retry(url: str, params: dict = None, headers: dict = None, timeout: int = REQUEST_TIMEOUT_SECONDS):
    """Execute GET request with exponential backoff and rate-limit awareness."""
    if not validate_external_url(url):
        raise ValueError("Blocked unsafe URL")
    req_headers = {"User-Agent": "NOVA-NEXUS-AI-Pulse/1.0"}
    if headers:
        req_headers.update(headers)
    last_exc = None
    for attempt in range(MAX_RETRIES + 1):
        try:
            resp = requests.get(url, params=params, headers=req_headers, timeout=timeout)
            if resp.status_code == 429:
                raise RuntimeError("Rate limited (HTTP 429)")
            resp.raise_for_status()
            return resp
        except Exception as exc:
            last_exc = exc
            if attempt < MAX_RETRIES:
                time.sleep(0.4 * (2 ** attempt))
    raise last_exc


_TZ_OFFSETS = {
    "EST": "-0500",
    "EDT": "-0400",
    "CST": "-0600",
    "CDT": "-0500",
    "MST": "-0700",
    "MDT": "-0600",
    "PST": "-0800",
    "PDT": "-0700",
    "GMT": "+0000",
    "UTC": "+0000",
}


def _parse_pub_date(raw_date: str) -> datetime:
    now = datetime.now(timezone.utc)
    if not raw_date:
        return now
    normalized = raw_date.strip()
    for tz_abbr, offset in _TZ_OFFSETS.items():
        normalized = re.sub(rf"\b{tz_abbr}\b", offset, normalized)
    try:
        dt = parsedate_to_datetime(normalized)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        dt_utc = dt.astimezone(timezone.utc)
        return now if dt_utc > now else dt_utc
    except Exception:
        pass
    for fmt in ("%Y%m%dT%H%M%SZ", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d %H:%M:%S"):
        try:
            dt_utc = datetime.strptime(normalized, fmt).replace(tzinfo=timezone.utc)
            return now if dt_utc > now else dt_utc
        except Exception:
            continue
    return now


GDELT_CATEGORY_QUERIES = [
    ("world", "sourcelang:eng (united nations OR summit OR diplomacy OR treaty)"),
    ("sports", "sourcelang:eng (football OR cricket OR nba OR tennis OR formula 1)"),
    ("entertainment", "sourcelang:eng (movie OR cinema OR netflix OR music album OR oscar)"),
    ("education", "sourcelang:eng (university OR school OR scholarship OR examination)"),
    ("environment", "sourcelang:eng (climate change OR wildlife OR renewable energy OR conservation)"),
    ("defence", "sourcelang:eng (military OR defence OR nato OR navy OR missile)"),
    ("crime_law", "sourcelang:eng (supreme court OR verdict OR police investigation OR cybercrime)"),
    ("weather", "sourcelang:eng (cyclone OR hurricane OR heatwave OR flood warning OR monsoon)"),
    ("travel", "sourcelang:eng (tourism OR airline OR airport OR travel advisory)"),
    ("gaming", "sourcelang:eng (video game OR esports OR playstation OR nintendo OR xbox)"),
    ("agriculture", "sourcelang:eng (agriculture OR crop OR harvest OR farmer OR irrigation)"),
    ("lifestyle", "sourcelang:eng (wellness OR fitness OR nutrition OR fashion)"),
    ("automotive", "sourcelang:eng (electric vehicle OR automaker OR autonomous car)"),
    ("human_stories", "sourcelang:eng (rescue operation OR humanitarian OR earthquake relief)"),
    ("awards", "sourcelang:eng (award ceremony OR nobel prize OR film festival)"),
]


def fetch_gdelt_articles(limit: int = 15, categories: list[str] | None = None) -> list[dict]:
    """Fetch live global news articles across categories from GDELT Project Doc API (free, no key needed)."""
    url = "https://api.gdeltproject.org/api/v2/doc/doc"
    articles: list[dict] = []
    seen_urls: set[str] = set()
    queries = GDELT_CATEGORY_QUERIES
    if categories:
        cat_set = set(categories)
        queries = [q for q in GDELT_CATEGORY_QUERIES if q[0] in cat_set] or GDELT_CATEGORY_QUERIES
    else:
        # Rotate 6 category queries per run so all 15+ categories get steady GDELT coverage without rate-limit spikes
        slot = int(time.time() // 600) % len(GDELT_CATEGORY_QUERIES)
        queries = [GDELT_CATEGORY_QUERIES[(slot + i) % len(GDELT_CATEGORY_QUERIES)] for i in range(6)]

    per_query = max(4, min(10, limit))
    ok_queries = 0
    consecutive_failures = 0
    for cat_slug, query_str in queries:
        params = {
            "query": query_str,
            "mode": "ArtList",
            "maxrecords": str(per_query),
            "format": "json",
            "sort": "DateDesc",
        }
        try:
            resp = _request_with_retry(url, params=params, timeout=7)
            data = resp.json()
            consecutive_failures = 0
            for item in data.get("articles", []):
                art_url = item.get("url", "")
                if art_url in seen_urls:
                    continue
                title = sanitize_text(item.get("title", ""), max_len=400)
                if not title or not validate_external_url(art_url):
                    continue
                seen_urls.add(art_url)
                domain = item.get("domain", "") or urllib.parse.urlparse(art_url).hostname or "Global Wire"
                articles.append({
                    "headline": title,
                    "summary_hint": "",
                    "source_name": domain.replace("www.", ""),
                    "source_url": art_url,
                    "image_url": item.get("socialimage", "") if validate_external_url(item.get("socialimage", "")) else "",
                    "country_hint": item.get("sourcecountry", ""),
                    "category_hint": cat_slug,
                    "language": "en",
                    "published_at": _parse_pub_date(item.get("seendate", "")),
                    "provider": "gdelt",
                })
            ok_queries += 1
            time.sleep(0.25)
        except Exception as exc:
            logger.warning("GDELT query (%s) error: %s", cat_slug, exc)
            consecutive_failures += 1
            if consecutive_failures >= 2:
                logger.warning("GDELT circuit-breaker tripped after %d consecutive failures; continuing with other providers.", consecutive_failures)
                break
            continue

    status_str = "ok" if ok_queries > 0 else "error"
    credential_manager.record_status("gdelt", status_str, f"Fetched {len(articles)} articles across {ok_queries} queries")
    return articles


RSS_SOURCES = [
    {"name": "BBC News", "url": "https://feeds.bbci.co.uk/news/world/rss.xml", "country": "GB", "category": "world"},
    {"name": "BBC Politics", "url": "https://feeds.bbci.co.uk/news/politics/rss.xml", "country": "GB", "category": "politics"},
    {"name": "BBC Business", "url": "https://feeds.bbci.co.uk/news/business/rss.xml", "country": "GB", "category": "business"},
    {"name": "BBC Technology", "url": "https://feeds.bbci.co.uk/news/technology/rss.xml", "country": "GB", "category": "technology"},
    {"name": "BBC Science", "url": "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml", "country": "GB", "category": "science"},
    {"name": "BBC Health", "url": "https://feeds.bbci.co.uk/news/health/rss.xml", "country": "GB", "category": "health"},
    {"name": "BBC Education", "url": "https://feeds.bbci.co.uk/news/education/rss.xml", "country": "GB", "category": "education"},
    {"name": "BBC Entertainment", "url": "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml", "country": "GB", "category": "entertainment"},
    {"name": "BBC Sport", "url": "https://feeds.bbci.co.uk/sport/rss.xml", "country": "GB", "category": "sports"},
    {"name": "BBC Football", "url": "https://feeds.bbci.co.uk/sport/football/rss.xml", "country": "GB", "category": "sports"},
    {"name": "BBC Cricket", "url": "https://feeds.bbci.co.uk/sport/cricket/rss.xml", "country": "GB", "category": "sports"},
    {"name": "ESPN Sports", "url": "https://www.espn.com/espn/rss/news", "country": "US", "category": "sports"},
    {"name": "ESPN Football", "url": "https://www.espn.com/espn/rss/soccer/news", "country": "US", "category": "sports"},
    {"name": "Al Jazeera", "url": "https://www.aljazeera.com/xml/rss/all.xml", "country": "QA", "category": "world"},
    {"name": "Deutsche Welle", "url": "https://rss.dw.com/rdf/rss-en-all", "country": "DE", "category": "world"},
    {"name": "NPR News", "url": "https://feeds.npr.org/1001/rss.xml", "country": "US", "category": "world"},
    {"name": "NPR Business", "url": "https://feeds.npr.org/1006/rss.xml", "country": "US", "category": "business"},
    {"name": "NPR Science", "url": "https://feeds.npr.org/1007/rss.xml", "country": "US", "category": "science"},
    {"name": "NPR Health", "url": "https://feeds.npr.org/103537970/rss.xml", "country": "US", "category": "health"},
    {"name": "NPR Education", "url": "https://feeds.npr.org/1013/rss.xml", "country": "US", "category": "education"},
    {"name": "NPR Pop Culture", "url": "https://feeds.npr.org/1048/rss.xml", "country": "US", "category": "entertainment"},
    {"name": "NASA Breaking", "url": "https://www.nasa.gov/rss/dyn/breaking_news.rss", "country": "US", "category": "science"},
    {"name": "UN Climate & Env", "url": "https://news.un.org/feed/subscribe/en/news/topic/climate-change/feed/rss.xml", "country": "GL", "category": "environment"},
    {"name": "IGN Gaming", "url": "https://feeds.feedburner.com/ign/games-all", "country": "US", "category": "gaming"},
    {"name": "NPR Food & Living", "url": "https://feeds.npr.org/1053/rss.xml", "country": "US", "category": "lifestyle"},
    {"name": "Electrek Mobility", "url": "https://electrek.co/feed/", "country": "US", "category": "automotive"},
    {"name": "Simple Flying", "url": "https://simpleflying.com/feed/", "country": "GL", "category": "travel"},
    {"name": "USDA News", "url": "https://www.usda.gov/rss/latest-releases.xml", "country": "US", "category": "agriculture"},
]


_TRACKING_PIXEL_RE = re.compile(
    r"(/tracking/|npr-rss-pixel|/pixel\.(gif|png)|spacer\.(gif|png)|1x1\.(gif|png)|doubleclick\.net|google-analytics\.com|scorecardresearch\.com)",
    re.I,
)


def is_tracking_pixel_url(url: str) -> bool:
    """Return True if URL matches known 1x1 analytics/tracking pixel patterns."""
    return bool(_TRACKING_PIXEL_RE.search((url or "").strip()))


def _extract_rss_image(item: ET.Element, raw_desc: str, raw_content: str) -> str:
    """Extract and SSRF-validate an article thumbnail/image URL from an RSS item (media:content -> media:thumbnail -> enclosure -> inline img)."""
    candidates: list[str] = []
    for tag in (
        "{http://search.yahoo.com/mrss/}content",
        "{http://search.yahoo.com/mrss/}thumbnail",
    ):
        for el in item.findall(tag):
            url = (el.attrib.get("url") or "").strip()
            medium = (el.attrib.get("medium") or "").lower()
            mime = (el.attrib.get("type") or "").lower()
            if url and (not mime or mime.startswith("image/") or medium == "image"):
                candidates.append(url)
    for enc in item.findall("enclosure"):
        url = (enc.attrib.get("url") or "").strip()
        mime = (enc.attrib.get("type") or "").lower()
        if url and (mime.startswith("image/") or re.search(r"\.(jpe?g|png|webp|gif)(\?|$)", url, re.I)):
            candidates.append(url)
    for html_blob in (raw_content, raw_desc):
        if html_blob:
            for m in re.finditer(r'<img\b([^>]+)>', html_blob, re.I):
                attrs = m.group(1)
                src_m = re.search(r'src=["\']([^"\']+)["\']', attrs, re.I)
                if not src_m:
                    continue
                if re.search(r'\b(?:width|height)=["\']?1["\']?(?:\s|$)', attrs, re.I):
                    continue
                candidates.append(src_m.group(1).strip())
    for url in candidates:
        if validate_external_url(url) and not is_tracking_pixel_url(url):
            return url
    return ""


def _probe_image_dimensions(head_bytes: bytes) -> tuple[int, int] | None:
    """Return (width, height) for PNG/GIF/JPEG if detectable from header bytes."""
    if head_bytes[:8] == b"\x89PNG\r\n\x1a\n" and len(head_bytes) >= 24:
        w, h = struct.unpack(">II", head_bytes[16:24])
        return w, h
    if head_bytes[:6] in (b"GIF87a", b"GIF89a") and len(head_bytes) >= 10:
        w, h = struct.unpack("<HH", head_bytes[6:10])
        return w, h
    if head_bytes[:2] == b"\xff\xd8":
        idx = 2
        n = len(head_bytes)
        while idx + 4 < n:
            if head_bytes[idx] != 0xFF:
                break
            marker = head_bytes[idx + 1]
            idx += 2
            if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
                continue
            if idx + 2 > n:
                break
            seg_len = struct.unpack(">H", head_bytes[idx : idx + 2])[0]
            if marker in (0xC0, 0xC1, 0xC2) and idx + 7 < n:
                h, w = struct.unpack(">HH", head_bytes[idx + 3 : idx + 7])
                return w, h
            idx += seg_len
    return None


def _all_redirect_urls_safe(resp, original_url: str) -> bool:
    """Ensure original URL, all redirect hops, and final URL pass SSRF checks."""
    urls = [original_url]
    for h in getattr(resp, "history", []) or []:
        if getattr(h, "url", None):
            urls.append(h.url)
    if getattr(resp, "url", None):
        urls.append(resp.url)
    return all(validate_external_url(u) for u in urls)


def validate_image_url(image_url: str, timeout: int = IMAGE_REQUEST_TIMEOUT) -> dict:
    """
    Validate an external image URL for SSRF safety, safe redirects, HTTP 200 status, image/* Content-Type
    (rejecting HTML pages), image format magic bytes, and minimum dimensions (rejects 1x1 pixels).
    Results are cached to avoid repeated requests to publishers.
    """
    url = (image_url or "").strip()
    if not validate_external_url(url) or is_tracking_pixel_url(url):
        return {"valid": False, "reason": "unsafe_or_invalid_url"}

    cache_key = f"nexus_ai_pulse:img_val:{hash(url)}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    result = {"valid": False, "reason": "unknown"}
    try:
        resp = requests.get(
            url,
            timeout=timeout,
            stream=True,
            headers={"User-Agent": "Mozilla/5.0 (compatible; NOVA-NewsBot/1.0)"},
        )
        if not _all_redirect_urls_safe(resp, url):
            resp.close()
            result = {"valid": False, "reason": "unsafe_redirect_destination"}
            cache.set(cache_key, result, timeout=3600)
            return result
        if resp.status_code != 200:
            resp.close()
            result = {"valid": False, "reason": f"http_{resp.status_code}"}
            cache.set(cache_key, result, timeout=3600)
            return result

        ctype = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if ctype and not ctype.startswith("image/"):
            resp.close()
            result = {"valid": False, "reason": f"non_image_content_type:{ctype}"}
            cache.set(cache_key, result, timeout=3600)
            return result

        head_bytes = b""
        for chunk in resp.iter_content(chunk_size=16384):
            if chunk:
                head_bytes += chunk
                if len(head_bytes) >= 32768:
                    break
        resp.close()

        low_head = head_bytes[:256].lstrip().lower()
        if low_head.startswith(b"<!doctype") or low_head.startswith(b"<html"):
            result = {"valid": False, "reason": "html_payload_rejected"}
            cache.set(cache_key, result, timeout=3600)
            return result

        is_known_magic = (
            head_bytes[:8] == b"\x89PNG\r\n\x1a\n"
            or head_bytes[:2] == b"\xff\xd8"
            or head_bytes[:6] in (b"GIF87a", b"GIF89a")
            or (head_bytes[:4] == b"RIFF" and head_bytes[8:12] == b"WEBP")
            or b"<svg" in low_head
        )
        if not ctype.startswith("image/") and not is_known_magic:
            result = {"valid": False, "reason": "unrecognized_image_format"}
            cache.set(cache_key, result, timeout=3600)
            return result

        dims = _probe_image_dimensions(head_bytes)
        if dims is not None:
            w, h = dims
            if w < 64 or h < 48:
                result = {"valid": False, "reason": f"too_small:{w}x{h}"}
                cache.set(cache_key, result, timeout=3600)
                return result

        result = {"valid": True, "content_type": ctype or "image/*", "dimensions": dims}
        cache.set(cache_key, result, timeout=21600)
        return result
    except requests.RequestException as exc:
        return {"valid": False, "reason": f"network_error:{type(exc).__name__}", "transient": True}


def _extract_jsonld_images(head_html: str) -> list[str]:
    """Extract image URLs from JSON-LD <script type='application/ld+json'> blocks."""
    urls: list[str] = []
    for m in re.finditer(
        r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
        head_html,
        re.I | re.S,
    ):
        try:
            data = json.loads(m.group(1).strip())
        except Exception:
            continue
        items = data if isinstance(data, list) else [data]
        for obj in items:
            if not isinstance(obj, dict):
                continue
            img = obj.get("image") or obj.get("thumbnailUrl")
            if isinstance(img, str):
                urls.append(img.strip())
            elif isinstance(img, dict) and isinstance(img.get("url"), str):
                urls.append(img["url"].strip())
            elif isinstance(img, list):
                for entry in img:
                    if isinstance(entry, str):
                        urls.append(entry.strip())
                    elif isinstance(entry, dict) and isinstance(entry.get("url"), str):
                        urls.append(entry["url"].strip())
    return urls


def extract_image_from_html(head_html: str, base_url: str = "") -> list[str]:
    """Extract ordered image candidates (og:image -> og:image:secure_url -> twitter:image -> JSON-LD) and resolve relative URLs."""
    candidates: list[str] = []
    for pat in (
        r'<meta[^>]+(?:property|name)=["\']og:image(?::secure_url)?["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']og:image(?::secure_url)?["\']',
        r'<meta[^>]+(?:property|name)=["\']twitter:image(?::src)?["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']twitter:image(?::src)?["\']',
    ):
        for m in re.finditer(pat, head_html, re.I):
            candidates.append(html.unescape(m.group(1).strip()))
    candidates.extend(_extract_jsonld_images(head_html))
    resolved: list[str] = []
    seen: set[str] = set()
    for c in candidates:
        if not c:
            continue
        abs_url = urllib.parse.urljoin(base_url, c) if base_url else c
        if abs_url not in seen:
            seen.add(abs_url)
            resolved.append(abs_url)
    return resolved


def _fetch_og_image(article_url: str, validate: bool = False, timeout: int = IMAGE_REQUEST_TIMEOUT) -> str:
    """
    SSRF-safe image discovery fallback from article HTML:
    Open Graph og:image -> og:image:secure_url -> Twitter/X twitter:image -> JSON-LD image metadata.
    Results are cached per article URL to avoid repeated publisher requests.
    """
    if not validate_external_url(article_url):
        return ""
    cache_key = f"nexus_ai_pulse:page_img:{hash(article_url)}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached
    try:
        resp = requests.get(
            article_url,
            timeout=timeout,
            stream=True,
            headers={"User-Agent": "Mozilla/5.0 (compatible; NOVA-NewsBot/1.0)"},
        )
        if not _all_redirect_urls_safe(resp, article_url):
            resp.close()
            cache.set(cache_key, "", timeout=3600)
            return ""
        if resp.status_code != 200:
            resp.close()
            if resp.status_code in (401, 403, 404, 410, 451):
                cache.set(cache_key, "", timeout=3600)
            return ""
        chunks = []
        total = 0
        for chunk in resp.iter_content(chunk_size=8192):
            if chunk:
                chunks.append(chunk)
                total += len(chunk)
                if total >= 65536:
                    break
        resp.close()
        head_html = b"".join(chunks).decode("utf-8", errors="ignore")
        final_base = getattr(resp, "url", None) or article_url
        for cand in extract_image_from_html(head_html, base_url=final_base):
            if not validate_external_url(cand):
                continue
            if not validate or validate_image_url(cand, timeout=timeout).get("valid"):
                cache.set(cache_key, cand, timeout=21600)
                return cand
    except Exception:
        return ""
    cache.set(cache_key, "", timeout=3600)
    return ""


def _extract_jsonld_description(head_html: str) -> str:
    """Extract description or articleBody snippet from JSON-LD blocks."""
    for m in re.finditer(
        r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
        head_html,
        re.I | re.S,
    ):
        try:
            data = json.loads(m.group(1).strip())
        except Exception:
            continue
        items = data if isinstance(data, list) else [data]
        for obj in items:
            if not isinstance(obj, dict):
                continue
            for key in ("description", "articleBody"):
                val = obj.get(key)
                if isinstance(val, str):
                    clean = sanitize_text(val, max_len=600)
                    if len(clean.split()) >= 15:
                        return clean
    return ""


def _extract_lead_paragraphs(html_text: str) -> str:
    """Extract first 2-4 substantive <p> paragraphs from article HTML (target ~60-140 words)."""
    cleaned_html = re.sub(r"<(script|style|nav|header|footer)[^>]*>.*?</\1>", " ", html_text, flags=re.I | re.S)
    paras: list[str] = []
    for m in re.finditer(r"<p\b[^>]*>(.*?)</p>", cleaned_html, re.I | re.S):
        txt = sanitize_text(re.sub(r"<[^>]+>", " ", m.group(1)), max_len=600)
        if len(txt.split()) >= 10 and not any(
            skip in txt.lower() for skip in ("cookie", "subscribe", "sign in", "javascript", "all rights reserved", "advertisement")
        ):
            paras.append(txt)
            if len(" ".join(paras).split()) >= 75:
                break
    return " ".join(paras).strip()


def extract_description_from_url(article_url: str, timeout: int = IMAGE_REQUEST_TIMEOUT) -> str:
    """
    SSRF-safe extraction of publisher og:description / meta description / twitter:description /
    JSON-LD description / lead paragraph. Cached per URL to avoid repeated publisher requests.
    """
    if not validate_external_url(article_url):
        return ""
    cache_key = f"nexus_ai_pulse:page_desc_v2:{hash(article_url)}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached
    try:
        resp = requests.get(
            article_url,
            timeout=timeout,
            stream=True,
            headers={"User-Agent": "Mozilla/5.0 (compatible; NOVA-NewsBot/1.0)"},
        )
        if not _all_redirect_urls_safe(resp, article_url) or resp.status_code != 200:
            resp.close()
            if resp.status_code in (401, 403, 404, 410, 451):
                cache.set(cache_key, "", timeout=3600)
            return ""
        chunks = []
        total = 0
        for chunk in resp.iter_content(chunk_size=16384):
            if chunk:
                chunks.append(chunk)
                total += len(chunk)
                if total >= 131072:
                    break
        resp.close()
        head_html = b"".join(chunks).decode("utf-8", errors="ignore")
        best = ""
        for pat in (
            r'<meta[^>]+(?:property|name)=["\']og:description["\'][^>]+content=["\']([^"\']+)["\']',
            r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\']og:description["\']',
            r'<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']+)["\']',
            r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+name=["\']description["\']',
            r'<meta[^>]+(?:property|name)=["\']twitter:description["\'][^>]+content=["\']([^"\']+)["\']',
        ):
            m = re.search(pat, head_html, re.I)
            if m:
                desc = sanitize_text(html.unescape(m.group(1).strip()), max_len=900)
                if len(desc.split()) > len(best.split()):
                    best = desc
        ld_desc = _extract_jsonld_description(head_html)
        if len(ld_desc.split()) > len(best.split()):
            best = ld_desc
        if len(best.split()) < 45:
            lead = _extract_lead_paragraphs(head_html)
            if len(lead.split()) > len(best.split()):
                best = lead
        if best and len(best.split()) >= 10:
            cache.set(cache_key, best, timeout=21600)
            return best
    except Exception:
        return ""
    cache.set(cache_key, "", timeout=3600)
    return ""


def fetch_rss_articles(limit_per_feed: int = 6) -> list[dict]:
    """Fetch headlines and summaries from authoritative global publisher RSS feeds."""
    scrapeops_key = credential_manager.get_api_key("SCRAPEOPS_API_KEY")
    collected = []
    ok_feeds = 0
    for feed in RSS_SOURCES:
        try:
            if scrapeops_key:
                resp = _request_with_retry(
                    "https://proxy.scrapeops.io/v1/",
                    params={"api_key": scrapeops_key, "url": feed["url"]},
                    timeout=10,
                )
            else:
                resp = _request_with_retry(feed["url"])
            root = ET.fromstring(resp.content)
            items = root.findall(".//item")[:limit_per_feed]
            for item in items:
                title = sanitize_text(item.findtext("title") or "", max_len=400)
                link = (item.findtext("link") or "").strip()
                raw_desc = item.findtext("description") or ""
                raw_content = item.findtext("{http://purl.org/rss/1.0/modules/content/}encoded") or ""
                desc = sanitize_text(raw_content if len(raw_content) > len(raw_desc) else raw_desc, max_len=1100)
                pub_raw = item.findtext("pubDate") or item.findtext("{http://purl.org/dc/elements/1.1/}date") or ""
                if not title or not validate_external_url(link):
                    continue
                img_url = _extract_rss_image(item, raw_desc, raw_content) or _fetch_og_image(link)
                collected.append({
                    "headline": title,
                    "summary_hint": desc,
                    "source_name": feed["name"],
                    "source_url": link,
                    "image_url": img_url,
                    "country_hint": feed["country"],
                    "category_hint": feed["category"],
                    "language": "en",
                    "published_at": _parse_pub_date(pub_raw),
                    "provider": "rss_wire",
                })
            ok_feeds += 1
        except Exception as exc:
            logger.warning("RSS feed %s error: %s", feed["name"], exc)
            continue

    status_str = "ok" if ok_feeds > 0 else "error"
    credential_manager.record_status("rss_wire", status_str, f"{ok_feeds}/{len(RSS_SOURCES)} feeds active")
    return collected


def fetch_newsapi_articles(limit: int = 15) -> list[dict]:
    """Fetch top headlines from NewsAPI when NEWSAPI_KEY is configured."""
    api_key = credential_manager.get_api_key("NEWSAPI_KEY")
    if not api_key:
        credential_manager.record_status("newsapi", "unconfigured")
        return []
    try:
        resp = _request_with_retry(
            "https://newsapi.org/v2/top-headlines",
            params={"language": "en", "pageSize": str(min(limit, 30))},
            headers={"X-Api-Key": api_key},
        )
        data = resp.json()
        articles = []
        for item in data.get("articles", []):
            art_url = item.get("url", "")
            title = sanitize_text(item.get("title", ""), max_len=400)
            if not title or not validate_external_url(art_url):
                continue
            source_name = sanitize_text((item.get("source") or {}).get("name") or "NewsAPI", max_len=100)
            img = item.get("urlToImage") or ""
            articles.append({
                "headline": title,
                "summary_hint": sanitize_text(item.get("description") or "", max_len=800),
                "source_name": source_name,
                "source_url": art_url,
                "image_url": img if validate_external_url(img) else "",
                "country_hint": "",
                "language": "en",
                "published_at": _parse_pub_date(item.get("publishedAt") or ""),
                "provider": "newsapi",
            })
        credential_manager.record_status("newsapi", "ok", f"Fetched {len(articles)} articles")
        return articles
    except Exception as exc:
        logger.warning("NewsAPI error: %s", exc)
        credential_manager.record_status("newsapi", "error", str(exc)[:120])
        return []


def fetch_guardian_articles(limit: int = 15) -> list[dict]:
    """Fetch articles from The Guardian Open Platform when GUARDIAN_API_KEY is configured."""
    api_key = credential_manager.get_api_key("GUARDIAN_API_KEY")
    if not api_key:
        credential_manager.record_status("guardian", "unconfigured")
        return []
    try:
        resp = _request_with_retry(
            "https://content.guardianapis.com/search",
            params={"api-key": api_key, "page-size": str(min(limit, 30)), "show-fields": "trailText,thumbnail"},
        )
        results = resp.json().get("response", {}).get("results", [])
        articles = []
        for item in results:
            art_url = item.get("webUrl", "")
            title = sanitize_text(item.get("webTitle", ""), max_len=400)
            if not title or not validate_external_url(art_url):
                continue
            fields = item.get("fields") or {}
            thumb = fields.get("thumbnail") or ""
            articles.append({
                "headline": title,
                "summary_hint": sanitize_text(fields.get("trailText") or "", max_len=800),
                "source_name": "The Guardian",
                "source_url": art_url,
                "image_url": thumb if validate_external_url(thumb) else "",
                "country_hint": "GB",
                "category_hint": item.get("sectionId") or "",
                "language": "en",
                "published_at": _parse_pub_date(item.get("webPublicationDate") or ""),
                "provider": "guardian",
            })
        credential_manager.record_status("guardian", "ok", f"Fetched {len(articles)} articles")
        return articles
    except Exception as exc:
        logger.warning("Guardian API error: %s", exc)
        credential_manager.record_status("guardian", "error", str(exc)[:120])
        return []


def collect_all_providers() -> list[dict]:
    """Collect articles from all active/configured providers independently."""
    raw = []
    raw.extend(fetch_rss_articles(limit_per_feed=4))
    raw.extend(fetch_gdelt_articles(limit=10))
    raw.extend(fetch_newsapi_articles(limit=15))
    raw.extend(fetch_guardian_articles(limit=15))
    return raw


# ---------------------------------------------------------------------------
# Video Security, Extraction & Official Publisher Channel Feeds
# ---------------------------------------------------------------------------

ALLOWED_VIDEO_EMBED_DOMAINS = (
    "youtube.com",
    "www.youtube.com",
    "www.youtube-nocookie.com",
    "youtu.be",
    "player.vimeo.com",
    "www.bbc.co.uk",
    "www.bbc.com",
    "www.aljazeera.com",
    "www.npr.org",
    "www.espn.com",
    "www.nasa.gov",
    "www.dw.com",
)


def normalize_youtube_embed_url(url: str) -> str:
    """Convert YouTube watch/short links to privacy-enhanced https://www.youtube-nocookie.com/embed/<id>."""
    raw = (url or "").strip()
    if not raw:
        return ""
    try:
        parsed = urllib.parse.urlparse(raw)
        host = (parsed.hostname or "").lower()
        vid_id = ""
        if host == "youtu.be":
            vid_id = parsed.path.strip("/").split("/")[0]
        elif host in ("youtube.com", "www.youtube.com", "m.youtube.com", "www.youtube-nocookie.com"):
            if parsed.path.startswith("/embed/"):
                vid_id = parsed.path.split("/embed/")[1].split("/")[0]
            elif parsed.path == "/watch":
                qs = urllib.parse.parse_qs(parsed.query)
                vid_id = (qs.get("v") or [""])[0]
            elif parsed.path.startswith("/shorts/"):
                vid_id = parsed.path.split("/shorts/")[1].split("/")[0]
        if vid_id and re.match(r"^[A-Za-z0-9_-]{6,20}$", vid_id):
            return f"https://www.youtube-nocookie.com/embed/{vid_id}?rel=0"
    except Exception:
        return ""
    return raw


def validate_video_embed_url(url: str) -> bool:
    """Enforce HTTPS, SSRF safety, and allowlisted video embed domains."""
    raw = (url or "").strip()
    if not validate_external_url(raw):
        return False
    try:
        parsed = urllib.parse.urlparse(raw)
        if parsed.scheme != "https":
            return False
        host = (parsed.hostname or "").lower()
        return any(host == d or host.endswith(f".{d}") for d in ALLOWED_VIDEO_EMBED_DOMAINS)
    except Exception:
        return False


def extract_video_from_html(head_html: str, base_url: str = "") -> dict | None:
    """Extract and validate an official video embed URL from OG/Twitter/JSON-LD metadata."""
    if not head_html:
        return None
    candidates: list[str] = []
    for pat in (
        r'<meta[^>]+(?:property|name)=["\']og:video:secure_url["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+(?:property|name)=["\']og:video:url["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+(?:property|name)=["\']og:video["\'][^>]+content=["\']([^"\']+)["\']',
        r'<meta[^>]+(?:property|name)=["\']twitter:player["\'][^>]+content=["\']([^"\']+)["\']',
    ):
        for m in re.finditer(pat, head_html, re.I):
            candidates.append(html.unescape(m.group(1).strip()))

    for m in re.finditer(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', head_html, re.I | re.S):
        try:
            data = json.loads(m.group(1).strip())
        except Exception:
            continue
        items = data if isinstance(data, list) else [data]
        for obj in items:
            if not isinstance(obj, dict):
                continue
            if obj.get("@type") == "VideoObject":
                for k in ("embedUrl", "contentUrl"):
                    if isinstance(obj.get(k), str):
                        candidates.append(obj[k].strip())
            elif isinstance(obj.get("video"), dict):
                for k in ("embedUrl", "contentUrl"):
                    if isinstance(obj["video"].get(k), str):
                        candidates.append(obj["video"][k].strip())

    for cand in candidates:
        if base_url and cand.startswith("/"):
            cand = urllib.parse.urljoin(base_url, cand)
        norm = normalize_youtube_embed_url(cand)
        if validate_video_embed_url(norm):
            host = (urllib.parse.urlparse(norm).hostname or "").lower()
            provider = "youtube" if "youtube" in host else host.replace("www.", "")
            return {"video_url": cand, "embed_url": norm, "provider": provider}
    return None


YOUTUBE_PUBLISHER_CHANNELS = [
    {"name": "BBC News", "channel_id": "UC16niRr50-MSBwiO3YDb3RA", "category": "world", "video_type": "News Report"},
    {"name": "Al Jazeera English", "channel_id": "UCNye-wNBqNL5ZzHSJj3l8Bg", "category": "world", "video_type": "News Report"},
    {"name": "DW News", "channel_id": "UCknLrEdhRCp1aegoMqRaCZg", "category": "world", "video_type": "News Report"},
    {"name": "NASA", "channel_id": "UCLA_DiR1FfKNvjuUpBHmylQ", "category": "science", "video_type": "Documentary"},
    {"name": "Veritasium", "channel_id": "UCHnyfMqiRRG1u-2MsSQLbXA", "category": "science", "video_type": "Explainer"},
    {"name": "National Geographic", "channel_id": "UCpVm7bg6pXKo1Pr6k5kxG9A", "category": "environment", "video_type": "Documentary"},
    {"name": "ESPN", "channel_id": "UCiWLfSweyRNmLpgEHekhoAg", "category": "sports", "video_type": "Match Highlights"},
    {"name": "Premier League", "channel_id": "UCG5qGWdu8nIRZqJ_GgDwQ-w", "category": "sports", "video_type": "Match Highlights"},
    {"name": "The Verge", "channel_id": "UCddiUEpeqJcYeBxX1IVBKvQ", "category": "technology", "video_type": "Review"},
    {"name": "Marques Brownlee", "channel_id": "UCBcRF18a7Qf58cCRy5xuWwQ", "category": "technology", "video_type": "Review"},
    {"name": "Bloomberg Television", "channel_id": "UCIALMKvObZNtJ6AmdCLP7Lg", "category": "business", "video_type": "Market Briefing"},
    {"name": "CNBC", "channel_id": "UCvJJ_dzjViJCoLf5uK9woHw", "category": "business", "video_type": "Market Briefing"},
    {"name": "TED", "channel_id": "UCAuUUnT6oDeKwE6v1NGQxug", "category": "education", "video_type": "Talk"},
    {"name": "IGN", "channel_id": "UCKy1dAqELo0zrOtPkf0eTMw", "category": "gaming", "video_type": "Trailer"},
    {"name": "Top Gear", "channel_id": "UCjOl2AUblVmg2rA_cRgZkFg", "category": "automotive", "video_type": "Review"},
]


def fetch_youtube_publisher_videos(limit_per_channel: int = 4) -> list[dict]:
    """Fetch official publisher/sports/science videos via public YouTube channel Atom feeds (zero API key)."""
    ns = {
        "atom": "http://www.w3.org/2005/Atom",
        "yt": "http://www.youtube.com/xml/schemas/2015",
        "media": "http://search.yahoo.com/mrss/",
    }
    videos: list[dict] = []
    ok_channels = 0
    for ch in YOUTUBE_PUBLISHER_CHANNELS:
        feed_url = f"https://www.youtube.com/feeds/videos.xml?channel_id={ch['channel_id']}"
        try:
            resp = _request_with_retry(feed_url, timeout=8)
            root = ET.fromstring(resp.content)
            for entry in root.findall("atom:entry", ns)[:limit_per_channel]:
                vid_id = (entry.findtext("yt:videoId", default="", namespaces=ns) or "").strip()
                title = sanitize_text(entry.findtext("atom:title", default="", namespaces=ns), max_len=400)
                pub_raw = entry.findtext("atom:published", default="", namespaces=ns)
                if not vid_id or not title:
                    continue
                watch_url = f"https://www.youtube.com/watch?v={vid_id}"
                embed_url = f"https://www.youtube-nocookie.com/embed/{vid_id}?rel=0"
                thumb_el = entry.find("media:group/media:thumbnail", ns)
                thumb_url = (thumb_el.attrib.get("url") if thumb_el is not None else "") or f"https://i.ytimg.com/vi/{vid_id}/hqdefault.jpg"
                if not validate_video_embed_url(embed_url):
                    continue
                low_t = title.lower()
                vtype = ch["video_type"]
                if "press conference" in low_t or "briefing" in low_t:
                    vtype = "Press Conference"
                elif "interview" in low_t:
                    vtype = "Interview"
                elif "highlight" in low_t or "goals" in low_t:
                    vtype = "Match Highlights"
                elif "trailer" in low_t or "teaser" in low_t:
                    vtype = "Trailer"
                elif "review" in low_t or "hands-on" in low_t:
                    vtype = "Review"
                elif "documentary" in low_t or "inside " in low_t:
                    vtype = "Documentary"
                elif "podcast" in low_t or "talk" in low_t:
                    vtype = "Talk"
                videos.append({
                    "video_url": watch_url,
                    "embed_url": embed_url,
                    "title": title,
                    "thumbnail_url": thumb_url if validate_external_url(thumb_url) else "",
                    "provider": "youtube",
                    "channel_name": ch["name"],
                    "category": ch["category"],
                    "video_type": vtype,
                    "language": "en",
                    "published_at": _parse_pub_date(pub_raw),
                })
            ok_channels += 1
        except Exception as exc:
            logger.warning("YouTube Atom feed %s error: %s", ch["name"], exc)
            continue

    credential_manager.record_status(
        "youtube_feeds",
        "ok" if ok_channels > 0 else "error",
        f"Fetched {len(videos)} videos from {ok_channels}/{len(YOUTUBE_PUBLISHER_CHANNELS)} official channels",
    )
    if not credential_manager.get_api_key("YOUTUBE_API_KEY"):
        credential_manager.record_status("youtube_api", "unconfigured")
    return videos


# ---------------------------------------------------------------------------
# Sports & Football Live Scores, Fixtures, Results & Standings (ESPN Public)
# ---------------------------------------------------------------------------

ESPN_SCOREBOARD_LEAGUES = [
    ("football", "eng.1", "English Premier League", "GB", False),
    ("football", "esp.1", "La Liga", "ES", False),
    ("football", "ita.1", "Serie A", "IT", False),
    ("football", "ger.1", "Bundesliga", "DE", False),
    ("football", "fra.1", "Ligue 1", "FR", False),
    ("football", "uefa.champions", "UEFA Champions League", "GL", False),
    ("football", "eng.w.1", "Women's Super League", "GB", True),
    ("football", "usa.1", "MLS", "US", False),
    ("basketball", "nba", "NBA", "US", False),
    ("tennis", "atp", "ATP Tour", "GL", False),
    ("motorsport", "f1", "Formula 1", "GL", False),
]

ESPN_STANDINGS_LEAGUES = [
    ("football", "eng.1", "English Premier League"),
    ("football", "esp.1", "La Liga"),
    ("football", "ita.1", "Serie A"),
    ("football", "ger.1", "Bundesliga"),
    ("football", "fra.1", "Ligue 1"),
]


def _map_espn_status(state: str, detail: str) -> str:
    s = (state or "").lower()
    d = (detail or "").lower()
    if s == "in":
        if "halftime" in d or d == "ht":
            return "halftime"
        if "extra" in d or "et" in d:
            return "extra_time"
        if "pen" in d:
            return "penalties"
        return "live"
    if s == "post":
        if "postponed" in d:
            return "postponed"
        if "cancel" in d:
            return "cancelled"
        return "fulltime"
    return "scheduled"


def fetch_sports_data() -> dict:
    """Fetch real fixtures, live scores, results, and standings from ESPN public APIs."""
    matches: list[dict] = []
    standings: list[dict] = []
    ok_endpoints = 0

    for sport, code, comp_name, country, is_womens in ESPN_SCOREBOARD_LEAGUES:
        espn_sport = "soccer" if sport == "football" else ("racing" if sport == "motorsport" else sport)
        url = f"https://site.api.espn.com/apis/site/v2/sports/{espn_sport}/{code}/scoreboard"
        try:
            resp = _request_with_retry(url, timeout=7)
            data = resp.json()
            for ev in data.get("events", [])[:12]:
                ev_id = str(ev.get("id") or "")
                if not ev_id:
                    continue
                comps = ev.get("competitions") or []
                if not comps:
                    continue
                comp = comps[0]
                competitors = comp.get("competitors") or []
                home = next((c for c in competitors if c.get("homeAway") == "home"), competitors[0] if competitors else {})
                away = next((c for c in competitors if c.get("homeAway") == "away"), competitors[1] if len(competitors) > 1 else {})
                home_name = sanitize_text((home.get("team") or {}).get("displayName") or home.get("athlete", {}).get("displayName") or ev.get("shortName") or "Home", max_len=140)
                away_name = sanitize_text((away.get("team") or {}).get("displayName") or away.get("athlete", {}).get("displayName") or "Away", max_len=140)
                st_obj = (comp.get("status") or {}).get("type") or {}
                mapped_status = _map_espn_status(st_obj.get("state", ""), st_obj.get("shortDetail", ""))
                kickoff_at = _parse_pub_date(ev.get("date") or "")
                venue = sanitize_text(((comp.get("venue") or {}).get("fullName") or ""), max_len=180)
                scorers = []
                for det in (comp.get("details") or [])[:12]:
                    athletes = det.get("athletesInvolved") or []
                    scorer_name = athletes[0].get("displayName") if athletes else ""
                    clock = (det.get("clock") or {}).get("displayValue") or ""
                    if scorer_name:
                        scorers.append({"player": scorer_name, "clock": clock, "type": (det.get("type") or {}).get("text", "Goal")})
                links = ev.get("links") or []
                src_url = links[0].get("href", "") if links else ""
                matches.append({
                    "external_id": f"espn:{code}:{ev_id}",
                    "sport": sport,
                    "competition_code": code,
                    "competition_name": comp_name,
                    "country": country,
                    "is_womens": is_womens,
                    "home_team": home_name,
                    "away_team": away_name,
                    "home_score": str(home.get("score") or "") if mapped_status != "scheduled" else "",
                    "away_score": str(away.get("score") or "") if mapped_status != "scheduled" else "",
                    "status": mapped_status,
                    "status_detail": sanitize_text(st_obj.get("shortDetail") or st_obj.get("description") or "", max_len=110),
                    "kickoff_at": kickoff_at,
                    "venue": venue,
                    "scorers": scorers,
                    "stats": {},
                    "provider": "espn_public",
                    "source_url": src_url if validate_external_url(src_url) else "",
                })
            ok_endpoints += 1
        except Exception as exc:
            logger.warning("ESPN scoreboard %s error: %s", code, exc)
            continue

    for sport, code, comp_name in ESPN_STANDINGS_LEAGUES:
        url = f"https://site.api.espn.com/apis/v2/sports/soccer/{code}/standings"
        try:
            resp = _request_with_retry(url, timeout=7)
            data = resp.json()
            children = data.get("children") or [data]
            entries = []
            for ch in children:
                entries = ((ch.get("standings") or {}).get("entries") or [])
                if entries:
                    break
            for idx, ent in enumerate(entries[:20], start=1):
                team = sanitize_text((ent.get("team") or {}).get("displayName") or "", max_len=140)
                if not team:
                    continue
                stat_map = {s.get("name"): s.get("value", 0) for s in (ent.get("stats") or []) if s.get("name")}
                standings.append({
                    "competition_code": code,
                    "competition_name": comp_name,
                    "sport": sport,
                    "season": str((data.get("season") or {}).get("year") or "current"),
                    "position": int(stat_map.get("rank", idx) or idx),
                    "team_name": team,
                    "played": int(stat_map.get("gamesPlayed", 0) or 0),
                    "won": int(stat_map.get("wins", 0) or 0),
                    "drawn": int(stat_map.get("ties", 0) or 0),
                    "lost": int(stat_map.get("losses", 0) or 0),
                    "goals_for": int(stat_map.get("pointsFor", 0) or 0),
                    "goals_against": int(stat_map.get("pointsAgainst", 0) or 0),
                    "goal_difference": int(stat_map.get("pointDifferential", 0) or 0),
                    "points": int(stat_map.get("points", 0) or 0),
                    "qualification_status": sanitize_text(((ent.get("note") or {}).get("description") or ""), max_len=75),
                    "provider": "espn_public",
                })
            ok_endpoints += 1
        except Exception as exc:
            logger.warning("ESPN standings %s error: %s", code, exc)
            continue

    credential_manager.record_status(
        "espn_sports",
        "ok" if ok_endpoints > 0 else "error",
        f"Loaded {len(matches)} matches, {len(standings)} standing rows across {ok_endpoints} endpoints",
    )
    if not credential_manager.get_api_key("FOOTBALL_DATA_API_KEY"):
        credential_manager.record_status("football_data", "unconfigured")
    if not credential_manager.get_api_key("API_FOOTBALL_KEY"):
        credential_manager.record_status("api_football", "unconfigured")
    return {"matches": matches, "standings": standings}


# ---------------------------------------------------------------------------
# Weather Intelligence (Open-Meteo Public API)
# ---------------------------------------------------------------------------

WEATHER_CITIES = [
    ("London", "GB", "United Kingdom", "Europe", 51.5072, -0.1276),
    ("New York", "US", "United States", "North America", 40.7128, -74.0060),
    ("Tokyo", "JP", "Japan", "Asia", 35.6762, 139.6503),
    ("New Delhi", "IN", "India", "Asia", 28.6139, 77.2090),
    ("Mumbai", "IN", "India", "Asia", 19.0760, 72.8777),
    ("Chennai", "IN", "India", "Asia", 13.0827, 80.2707),
    ("Doha", "QA", "Qatar", "Middle East", 25.2854, 51.5310),
    ("Berlin", "DE", "Germany", "Europe", 52.5200, 13.4050),
    ("Paris", "FR", "France", "Europe", 48.8566, 2.3522),
    ("Sydney", "AU", "Australia", "Oceania", -33.8688, 151.2093),
    ("Singapore", "SG", "Singapore", "Asia", 1.3521, 103.8198),
    ("Dubai", "AE", "United Arab Emirates", "Middle East", 25.2048, 55.2708),
    ("Toronto", "CA", "Canada", "North America", 43.6532, -79.3832),
    ("São Paulo", "BR", "Brazil", "Latin America", -23.5505, -46.6333),
    ("Nairobi", "KE", "Kenya", "Africa", -1.2921, 36.8219),
]

_WMO_CODES = {
    0: "Clear Sky",
    1: "Mainly Clear",
    2: "Partly Cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Rime Fog",
    51: "Light Drizzle",
    53: "Moderate Drizzle",
    55: "Dense Drizzle",
    61: "Light Rain",
    63: "Moderate Rain",
    65: "Heavy Rain",
    71: "Light Snow",
    73: "Moderate Snow",
    75: "Heavy Snowstorm",
    80: "Rain Showers",
    81: "Heavy Showers",
    82: "Violent Rainstorms",
    95: "Thunderstorm",
    96: "Thunderstorm with Hail",
    99: "Severe Thunderstorm",
}


def fetch_weather_data() -> list[dict]:
    """Fetch real-time global city conditions & 5-day forecasts from Open-Meteo (zero API key)."""
    observations: list[dict] = []
    ok_count = 0
    for city, country, cname, region, lat, lon in WEATHER_CITIES:
        try:
            resp = _request_with_retry(
                "https://api.open-meteo.com/v1/forecast",
                params={
                    "latitude": str(lat),
                    "longitude": str(lon),
                    "current": "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m",
                    "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum",
                    "forecast_days": "5",
                    "timezone": "UTC",
                },
                timeout=6,
            )
            data = resp.json()
            cur = data.get("current") or {}
            daily = data.get("daily") or {}
            wcode = int(cur.get("weather_code", 0) or 0)
            temp_c = float(cur.get("temperature_2m", 0.0) or 0.0)
            wind_kph = float(cur.get("wind_speed_10m", 0.0) or 0.0)
            cond = _WMO_CODES.get(wcode, "Fair")
            is_severe = wcode >= 80 or temp_c >= 40.0 or temp_c <= -10.0 or wind_kph >= 55.0
            alert_msg = ""
            if wcode >= 95:
                alert_msg = f"Severe thunderstorm alert in {city}"
            elif temp_c >= 40.0:
                alert_msg = f"Extreme heatwave warning ({temp_c:.1f}°C) in {city}"
            elif wind_kph >= 55.0:
                alert_msg = f"High wind advisory ({wind_kph:.0f} km/h) in {city}"
            elif wcode in (65, 75, 81, 82):
                alert_msg = f"Severe {cond.lower()} advisory in {city}"

            dates = daily.get("time") or []
            tmax = daily.get("temperature_2m_max") or []
            tmin = daily.get("temperature_2m_min") or []
            precip = daily.get("precipitation_sum") or []
            dcodes = daily.get("weather_code") or []
            forecast_days = []
            for i in range(min(5, len(dates))):
                forecast_days.append({
                    "date": dates[i],
                    "temp_max_c": tmax[i] if i < len(tmax) else None,
                    "temp_min_c": tmin[i] if i < len(tmin) else None,
                    "precipitation_mm": precip[i] if i < len(precip) else 0.0,
                    "condition": _WMO_CODES.get(int(dcodes[i] or 0), "Fair") if i < len(dcodes) else cond,
                })

            obs_time = _parse_pub_date((cur.get("time") or "") + ":00Z") if cur.get("time") and len(cur.get("time")) == 16 else datetime.now(timezone.utc)
            observations.append({
                "city": city,
                "country": country,
                "country_name": cname,
                "region": region,
                "latitude": lat,
                "longitude": lon,
                "temperature_c": temp_c,
                "apparent_temperature_c": float(cur.get("apparent_temperature", temp_c) or temp_c),
                "humidity_pct": int(cur.get("relative_humidity_2m", 0) or 0),
                "wind_kph": wind_kph,
                "condition": cond,
                "weather_code": wcode,
                "is_severe": is_severe,
                "alert_summary": alert_msg,
                "daily_forecast": forecast_days,
                "observed_at": obs_time,
                "provider": "open_meteo",
            })
            ok_count += 1
        except Exception as exc:
            logger.warning("Open-Meteo %s error: %s", city, exc)
            continue

    credential_manager.record_status(
        "open_meteo",
        "ok" if ok_count > 0 else "error",
        f"Updated {ok_count}/{len(WEATHER_CITIES)} global cities",
    )
    if not credential_manager.get_api_key("OPENWEATHER_API_KEY"):
        credential_manager.record_status("openweather", "unconfigured")
    return observations

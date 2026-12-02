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
import logging
import os
import re
import socket
import threading
import time
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from functools import lru_cache
import requests

logger = logging.getLogger(__name__)

REQUEST_TIMEOUT_SECONDS = 8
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
            "newsapi": {"auth_type": "api_key", "configured": bool(self.get_api_key("NEWSAPI_KEY"))},
            "guardian": {"auth_type": "api_key", "configured": bool(self.get_api_key("GUARDIAN_API_KEY"))},
            "nyt": {"auth_type": "api_key", "configured": bool(self.get_api_key("NYT_API_KEY"))},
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


def _parse_pub_date(raw_date: str) -> datetime:
    if not raw_date:
        return datetime.now(timezone.utc)
    try:
        dt = parsedate_to_datetime(raw_date)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        pass
    for fmt in ("%Y%m%dT%H%M%SZ", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(raw_date.strip(), fmt).replace(tzinfo=timezone.utc)
        except Exception:
            continue
    return datetime.now(timezone.utc)


def fetch_gdelt_articles(limit: int = 15) -> list[dict]:
    """Fetch live global news articles from the GDELT Project Doc API (free, no key needed)."""
    url = "https://api.gdeltproject.org/api/v2/doc/doc"
    params = {
        "query": "sourcelang:eng (technology OR economy OR science OR world OR climate OR health)",
        "mode": "ArtList",
        "maxrecords": str(min(limit, 25)),
        "format": "json",
        "sort": "DateDesc",
    }
    try:
        resp = _request_with_retry(url, params=params)
        data = resp.json()
        articles = []
        for item in data.get("articles", []):
            art_url = item.get("url", "")
            title = sanitize_text(item.get("title", ""), max_len=400)
            if not title or not validate_external_url(art_url):
                continue
            domain = item.get("domain", "") or urllib.parse.urlparse(art_url).hostname or "Global Wire"
            articles.append({
                "headline": title,
                "summary_hint": sanitize_text(item.get("seendate", "")),
                "source_name": domain.replace("www.", ""),
                "source_url": art_url,
                "image_url": item.get("socialimage", "") if validate_external_url(item.get("socialimage", "")) else "",
                "country_hint": item.get("sourcecountry", ""),
                "language": "en",
                "published_at": _parse_pub_date(item.get("seendate", "")),
                "provider": "gdelt",
            })
        credential_manager.record_status("gdelt", "ok", f"Fetched {len(articles)} articles")
        return articles
    except Exception as exc:
        logger.warning("GDELT provider error: %s", exc)
        credential_manager.record_status("gdelt", "error", str(exc)[:120])
        return []


RSS_SOURCES = [
    {"name": "BBC News", "url": "https://feeds.bbci.co.uk/news/world/rss.xml", "country": "GB", "category": "world"},
    {"name": "BBC Technology", "url": "https://feeds.bbci.co.uk/news/technology/rss.xml", "country": "GB", "category": "technology"},
    {"name": "Al Jazeera", "url": "https://www.aljazeera.com/xml/rss/all.xml", "country": "QA", "category": "world"},
    {"name": "Deutsche Welle", "url": "https://rss.dw.com/rdf/rss-en-all", "country": "DE", "category": "world"},
    {"name": "NPR News", "url": "https://feeds.npr.org/1001/rss.xml", "country": "US", "category": "world"},
]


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
                desc = sanitize_text(item.findtext("description") or "", max_len=800)
                pub_raw = item.findtext("pubDate") or item.findtext("{http://purl.org/dc/elements/1.1/}date") or ""
                if not title or not validate_external_url(link):
                    continue
                collected.append({
                    "headline": title,
                    "summary_hint": desc,
                    "source_name": feed["name"],
                    "source_url": link,
                    "image_url": "",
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
    raw.extend(fetch_rss_articles(limit_per_feed=6))
    raw.extend(fetch_gdelt_articles(limit=15))
    raw.extend(fetch_newsapi_articles(limit=15))
    raw.extend(fetch_guardian_articles(limit=15))
    return raw

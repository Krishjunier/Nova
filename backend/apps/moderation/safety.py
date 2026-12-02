"""
NOVA 2.6 — Content Safety, Spam & Duplicate Detection Engine
============================================================
Detects spam bursts, duplicate posts, hashtag stuffing, link spam, and harmful patterns.
Maintains strict separation between automated detection and human moderation enforcement.
"""

import re
import hashlib
import unicodedata
from datetime import datetime, timedelta, timezone as py_tz
from django.utils import timezone
from apps.messaging.mongodb_client import get_db

URL_PATTERN = re.compile(r'https?://\S+', re.IGNORECASE)
HASHTAG_PATTERN = re.compile(r'#\w+')

# High-severity spam/scam/abuse indicators for flagging into review queue
FLAGGED_KEYWORDS = (
    'free crypto giveaway',
    'double your bitcoin',
    'claim your urgent prize',
    'guaranteed 100x profit',
    'click here for free nitro',
)


def _normalize_text(content: str) -> str:
    nfkc = unicodedata.normalize('NFKC', content or '').strip().lower()
    return re.sub(r'\s+', ' ', nfkc)


def compute_content_hash(content: str) -> str:
    return hashlib.sha256(_normalize_text(content).encode('utf-8')).hexdigest()


def _is_near_duplicate(text_a: str, text_b: str, threshold: float = 0.80) -> bool:
    """Detects near-duplicate text (minor wording/punctuation tweaks) via word Jaccard similarity."""
    words_a = set(re.findall(r'\w+', _normalize_text(text_a)))
    words_b = set(re.findall(r'\w+', _normalize_text(text_b)))
    if len(words_a) < 5 or len(words_b) < 5:
        return False
    intersection = len(words_a & words_b)
    union = len(words_a | words_b)
    return (intersection / union) >= threshold if union > 0 else False


def check_post_safety(user, content: str) -> dict:
    """
    Evaluates a post submission before or during creation.
    Returns:
      {
        'is_safe': bool,
        'action': 'allow' | 'flag_for_review' | 'block_duplicate' | 'rate_limit_block',
        'risk_score': int (0-100),
        'flags': list[str],
        'message': str
      }
    """
    from apps.posts.models import Post

    clean_text = (content or '').strip()
    flags = []
    risk_score = 0

    now = timezone.now()

    # 1. Rapid-fire / Automated Spam Burst Detection (>= 5 posts in 60 seconds)
    if user and user.is_authenticated:
        recent_count = Post.objects.filter(
            author=user,
            created_at__gte=now - timedelta(seconds=60),
            is_deleted=False
        ).count()
        if recent_count >= 5:
            flags.append('rapid_spam_burst')
            risk_score += 60
            return {
                'is_safe': False,
                'action': 'rate_limit_block',
                'risk_score': min(100, risk_score),
                'flags': flags,
                'message': 'You are posting too fast. Please wait a moment before posting again.',
            }

    # 2. Duplicate Content Detection (same user posting identical text within 10 minutes)
    if user and user.is_authenticated and len(clean_text) >= 8:
        content_hash = compute_content_hash(clean_text)
        recent_posts = Post.objects.filter(
            author=user,
            created_at__gte=now - timedelta(minutes=10),
            is_deleted=False
        ).values_list('content', flat=True)[:15]
        for prev in recent_posts:
            if compute_content_hash(prev) == content_hash or _is_near_duplicate(clean_text, prev):
                flags.append('duplicate_content')
                risk_score += 50
                return {
                    'is_safe': False,
                    'action': 'block_duplicate',
                    'risk_score': min(100, risk_score),
                    'flags': flags,
                    'message': 'Duplicate or near-duplicate post detected. You recently shared very similar content.',
                }

    # 3. Hashtag Stuffing Detection (> 10 hashtags)
    hashtags = HASHTAG_PATTERN.findall(clean_text)
    if len(hashtags) > 10:
        flags.append('hashtag_stuffing')
        risk_score += 35

    # 4. Excessive Link Spam (> 4 external URLs)
    urls = URL_PATTERN.findall(clean_text)
    if len(urls) > 4:
        flags.append('excessive_links')
        risk_score += 35

    # 5. Scam / Harmful Keyword Screening (Flag for review, do NOT auto-ban)
    lower_text = clean_text.lower()
    for kw in FLAGGED_KEYWORDS:
        if kw in lower_text:
            flags.append('suspicious_scam_pattern')
            risk_score += 45
            break

    action = 'flag_for_review' if risk_score >= 45 else 'allow'

    return {
        'is_safe': risk_score < 45,
        'action': action,
        'risk_score': min(100, risk_score),
        'flags': flags,
        'message': 'Flagged for moderation review' if action == 'flag_for_review' else 'OK',
    }


def log_moderation_audit(actor_id: str, action: str, target_type: str, target_id: str, details: dict = None):
    """
    Writes immutable moderation & safety audit events to MongoDB Atlas `moderation_audit_log`.
    """
    try:
        db = get_db()
        col = db['moderation_audit_log']
        col.insert_one({
            'actor_id': str(actor_id),
            'action': action,
            'target_type': target_type,
            'target_id': str(target_id),
            'details': details or {},
            'created_at': datetime.now(py_tz.utc),
        })
    except Exception as e:
        print(f"Notice: Moderation audit log error: {e}")

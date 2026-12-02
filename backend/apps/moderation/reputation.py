"""
NOVA 2.6 — Account Reputation & Trust Score Engine
==================================================
Computes behavioral trust scores (0-100) and trust tiers for accounts.
Only validated moderation outcomes (confirmed violations) penalize trust score
to prevent coordinated false-reporting or mass-blocking manipulation.
"""

from django.utils import timezone
from .models import Report


def compute_account_reputation(user) -> dict:
    """
    Calculates account trust score (0-100) and tier ('trusted', 'standard', 'probation', 'restricted').
    Pending or dismissed reports do NOT penalize trust score.
    """
    if not user or not user.is_authenticated:
        return {'score': 50, 'tier': 'standard', 'factors': []}

    score = 70
    factors = []
    now = timezone.now()

    # Positive trust signals
    if getattr(user, 'is_verified', False):
        score += 15
        factors.append({'label': 'Verified account', 'delta': +15})

    age_days = (now - user.date_joined).total_seconds() / 86400.0 if user.date_joined else 0
    if age_days >= 30:
        score += 10
        factors.append({'label': 'Established account (30+ days)', 'delta': +10})
    elif age_days >= 7:
        score += 5
        factors.append({'label': 'Active account (7+ days)', 'delta': +5})

    if getattr(user, 'post_count', 0) >= 3:
        score += 5
        factors.append({'label': 'Consistent contributor', 'delta': +5})

    # Only validated moderation outcomes (status='reviewed') affect reputation
    confirmed_reports = Report.objects.filter(reported_user=user, status='reviewed').count()

    if confirmed_reports > 0:
        deduction = confirmed_reports * 15
        score -= deduction
        factors.append({'label': f'{confirmed_reports} confirmed policy violation(s)', 'delta': -deduction})

    if not user.is_active:
        score = 0
        factors.append({'label': 'Account suspended/inactive', 'delta': -100})

    score = max(0, min(100, score))

    if score >= 80:
        tier = 'trusted'
    elif score >= 50:
        tier = 'standard'
    elif score >= 25:
        tier = 'probation'
    else:
        tier = 'restricted'

    return {
        'user_id': str(user.id),
        'username': user.username,
        'score': score,
        'tier': tier,
        'is_active': user.is_active,
        'factors': factors,
    }

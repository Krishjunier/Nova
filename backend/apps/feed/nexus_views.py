from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import GlobalNewsArticle, SavedNewsArticle
from .news_providers import credential_manager
from .news_service import (
    ask_nova_ai_about_article,
    decode_cursor,
    encode_cursor,
    get_coverage_analytics,
    get_daily_briefing,
    get_intelligence_dashboard,
    get_news_metadata,
    get_or_create_translations,
    get_publishing_schedule,
    get_translation_metrics,
    ingest_global_news,
    query_global_news,
    serialize_article,
)
from .tasks import get_task_metrics


class NexusNewsFeedView(APIView):
    """
    GET /api/nexus/news/
    Common global news feed with cursor-based pagination and multi-dimensional filters.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        if GlobalNewsArticle.objects.count() == 0:
            ingest_global_news()

        data = query_global_news(
            category=request.query_params.get("category", ""),
            country=request.query_params.get("country", ""),
            region=request.query_params.get("region", ""),
            language=request.query_params.get("language", ""),
            label=request.query_params.get("label", ""),
            breaking=request.query_params.get("breaking", "").lower() in ("1", "true", "yes"),
            trending=request.query_params.get("trending", "").lower() in ("1", "true", "yes"),
            q=request.query_params.get("q", ""),
            cursor=request.query_params.get("cursor", ""),
            limit=int(request.query_params.get("limit", 20) or 20),
            lang=request.query_params.get("lang", ""),
            user=request.user,
        )
        return Response(data, status=status.HTTP_200_OK)


class NexusNewsIngestView(APIView):
    """POST /api/nexus/news/ingest/ — Run multi-provider ingestion & clustering."""
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        stats = ingest_global_news()
        return Response(stats, status=status.HTTP_200_OK)


class NexusNewsMetadataView(APIView):
    """GET /api/nexus/news/meta/ — Standardized countries, regions, categories, languages, provider health."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response(get_news_metadata(), status=status.HTTP_200_OK)


class NexusNewsBriefingView(APIView):
    """GET /api/nexus/news/briefing/ — Common global AI Daily & Audio Briefing."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        if GlobalNewsArticle.objects.count() == 0:
            ingest_global_news()
        lang = request.query_params.get("lang", "")
        if not lang and request.user.is_authenticated:
            lang = getattr(request.user, "preferred_language", "en")
        tz = request.query_params.get("tz", "")
        if not tz and request.user.is_authenticated:
            tz = getattr(request.user, "timezone", "UTC")
        return Response(get_daily_briefing(lang=lang or "en", user_timezone=tz or "UTC"), status=status.HTTP_200_OK)


class NexusNewsTranslateView(APIView):
    """POST /api/nexus/news/<uuid:article_id>/translate/ — On-demand centralized translation."""
    permission_classes = [permissions.AllowAny]

    def post(self, request, article_id):
        article = get_object_or_404(GlobalNewsArticle, id=article_id)
        lang = (request.data.get("language") or "en").strip().lower()
        tr_map = get_or_create_translations([article], lang, allow_remote=True, max_remote_batch=1)
        return Response(
            serialize_article(article, translation=tr_map.get(str(article.id)), requested_lang=lang),
            status=status.HTTP_200_OK,
        )


class NexusNewsScheduleView(APIView):
    """GET /api/nexus/news/schedule/ — Continuous ingestion & scheduled briefing times in user timezone."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        tz = request.query_params.get("tz", "")
        if not tz and request.user.is_authenticated:
            tz = getattr(request.user, "timezone", "UTC")
        return Response(get_publishing_schedule(user_timezone=tz or "UTC"), status=status.HTTP_200_OK)


class NexusNewsBookmarkToggleView(APIView):
    """POST /api/nexus/news/<uuid:article_id>/bookmark/ — User-specific saved story toggle."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, article_id):
        article = get_object_or_404(GlobalNewsArticle, id=article_id)
        existing = SavedNewsArticle.objects.filter(user=request.user, article=article).first()
        if existing:
            existing.delete()
            return Response({"bookmarked": False, "article_id": str(article.id)}, status=status.HTTP_200_OK)
        SavedNewsArticle.objects.create(user=request.user, article=article)
        return Response({"bookmarked": True, "article_id": str(article.id)}, status=status.HTTP_201_CREATED)


class NexusSavedNewsListView(APIView):
    """GET /api/nexus/news/saved/ — User-specific cursor-paginated saved stories."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        limit = max(1, min(int(request.query_params.get("limit", 20) or 20), 50))
        cursor_str = request.query_params.get("cursor", "")
        qs = SavedNewsArticle.objects.filter(user=request.user).select_related("article").order_by("-created_at", "-id")
        decoded = decode_cursor(cursor_str)
        if decoded:
            c_dt, c_id = decoded
            from django.db.models import Q
            qs = qs.filter(Q(created_at__lt=c_dt) | Q(created_at=c_dt, id__lt=c_id))
        items = list(qs[: limit + 1])
        has_next = len(items) > limit
        page_items = items[:limit]
        next_cursor = (
            encode_cursor(page_items[-1].created_at, str(page_items[-1].id))
            if has_next and page_items
            else None
        )
        return Response({
            "results": [serialize_article(s.article, bookmarked=True) for s in page_items],
            "pagination": {
                "limit": limit,
                "next_cursor": next_cursor,
                "has_next": has_next,
            },
        })


class NexusNewsAskAIView(APIView):
    """POST /api/nexus/news/<uuid:article_id>/ask/ — Ask NOVA AI grounded in article facts."""
    permission_classes = [permissions.AllowAny]

    def post(self, request, article_id):
        article = get_object_or_404(GlobalNewsArticle, id=article_id)
        question = request.data.get("question", "")
        lang = request.data.get("lang") or request.data.get("language") or "en"
        result = ask_nova_ai_about_article(article, question, lang=lang)
        return Response(result, status=status.HTTP_200_OK)


class NexusNewsCoverageView(APIView):
    """GET /api/nexus/news/coverage/ — Public geographic, language, source & category coverage."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response(get_coverage_analytics(), status=status.HTTP_200_OK)


class NexusNewsHealthView(APIView):
    """GET /api/nexus/news/health/ — Admin-only operational health & telemetry."""
    permission_classes = [permissions.IsAdminUser]

    def get(self, request):
        return Response(get_intelligence_dashboard(get_task_metrics()), status=status.HTTP_200_OK)

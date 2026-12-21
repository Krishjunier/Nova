from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import GlobalNewsArticle, NewsArticleComment, SavedNewsArticle
from .news_providers import credential_manager
from .news_service import (
    ask_nova_ai_about_article,
    create_article_comment,
    decode_cursor,
    delete_article_comment,
    encode_cursor,
    get_article_detail,
    get_article_interactions,
    get_coverage_analytics,
    get_daily_briefing,
    get_discussion_summary,
    get_global_news_overview,
    get_intelligence_dashboard,
    get_news_metadata,
    get_or_create_translations,
    get_publishing_schedule,
    get_related_coverage,
    get_sports_intelligence,
    get_translation_metrics,
    get_trending_news_hashtags,
    get_video_intelligence,
    get_weather_intelligence,
    ingest_global_news,
    ingest_sports_intelligence,
    ingest_video_intelligence,
    ingest_weather_intelligence,
    list_article_comments,
    overlay_social_interactions,
    query_global_news,
    report_article_comment,
    serialize_article,
    toggle_article_like,
    toggle_article_repost,
    toggle_comment_like,
    update_article_comment,
)
from .tasks import get_task_metrics


class NexusNewsFeedView(APIView):
    """
    GET /api/nexus/news/
    Common global news feed with cursor-based pagination and multi-dimensional filters.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        import logging
        logger = logging.getLogger(__name__)
        try:
            if GlobalNewsArticle.objects.count() == 0:
                ingest_global_news()
        except Exception as exc:
            logger.warning("Global news fallback ingestion failed: %s", exc)

        tab = (request.query_params.get("tab") or "").strip().lower()
        breaking = request.query_params.get("breaking", "").lower() in ("1", "true", "yes") or tab == "breaking"
        trending = request.query_params.get("trending", "").lower() in ("1", "true", "yes") or tab == "trending"
        try:
            limit = int(request.query_params.get("limit", 20) or 20)
        except (TypeError, ValueError):
            limit = 20

        try:
            data = query_global_news(
                category=request.query_params.get("category", ""),
                country=request.query_params.get("country", ""),
                region=request.query_params.get("region", ""),
                language=request.query_params.get("language", ""),
                label=request.query_params.get("label", ""),
                breaking=breaking,
                trending=trending,
                hashtag=request.query_params.get("hashtag", ""),
                q=request.query_params.get("q", ""),
                cursor=request.query_params.get("cursor", ""),
                limit=limit,
                lang=request.query_params.get("lang", ""),
                user=request.user,
            )
            return Response(data, status=status.HTTP_200_OK)
        except Exception as exc:
            logger.exception("NexusNewsFeedView failed: %s", exc)
            return Response(
                {
                    "results": [],
                    "pagination": {"limit": max(1, min(limit, 50)), "next_cursor": None, "has_next": False},
                    "display_language": (request.query_params.get("lang") or "en").strip().lower(),
                    "error": "News feed temporarily unavailable.",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )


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
        lang = (
            request.query_params.get("lang")
            or getattr(request.user, "preferred_language", "en")
            or "en"
        ).strip().lower()
        articles_list = [s.article for s in page_items]
        tr_map = (
            get_or_create_translations(articles_list, lang, allow_remote=False)
            if lang != "en"
            else {}
        )
        results = [
            serialize_article(
                s.article,
                bookmarked=True,
                translation=tr_map.get(str(s.article.id)),
                requested_lang=lang,
            )
            for s in page_items
        ]
        overlay_social_interactions(results, user=request.user)
        return Response({
            "results": results,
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
        history = request.data.get("history")
        result = ask_nova_ai_about_article(
            article,
            question,
            lang=lang,
            history=history if isinstance(history, list) else None,
        )
        return Response(result, status=status.HTTP_200_OK)


class NexusNewsCoverageView(APIView):
    """GET /api/nexus/news/coverage/ — Public geographic, language, source & category coverage."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        return Response(get_coverage_analytics(), status=status.HTTP_200_OK)


class NexusNewsRelatedCoverageView(APIView):
    """GET /api/nexus/news/<uuid:article_id>/related/ — Cluster source comparison & AI event summary."""
    permission_classes = [permissions.AllowAny]

    def get(self, request, article_id):
        get_object_or_404(GlobalNewsArticle, id=article_id)
        lang = request.query_params.get("lang", "")
        if not lang and request.user.is_authenticated:
            lang = getattr(request.user, "preferred_language", "en")
        return Response(get_related_coverage(str(article_id), lang=lang or "en"), status=status.HTTP_200_OK)


class NexusNewsHealthView(APIView):
    """GET /api/nexus/news/health/ — Admin-only operational health & telemetry."""
    permission_classes = [permissions.IsAdminUser]

    def get(self, request):
        return Response(get_intelligence_dashboard(get_task_metrics()), status=status.HTTP_200_OK)


class NexusNewsDetailView(APIView):
    """GET /api/nexus/news/<uuid:article_id>/ — Dedicated article detail, interactions & intelligence."""
    permission_classes = [permissions.AllowAny]

    def get(self, request, article_id):
        get_object_or_404(GlobalNewsArticle, id=article_id)
        lang = request.query_params.get("lang", "")
        if not lang and request.user.is_authenticated:
            lang = getattr(request.user, "preferred_language", "en")
        client_ip = (request.META.get("HTTP_X_FORWARDED_FOR") or request.META.get("REMOTE_ADDR") or "").split(",")[0].strip()
        return Response(
            get_article_detail(str(article_id), lang=lang or "en", user=request.user, client_ip=client_ip),
            status=status.HTTP_200_OK,
        )


class NexusNewsInteractionsView(APIView):
    """GET /api/nexus/news/<uuid:article_id>/interactions/ — Live social interaction counts & user flags."""
    permission_classes = [permissions.AllowAny]

    def get(self, request, article_id):
        article = get_object_or_404(GlobalNewsArticle, id=article_id)
        return Response(get_article_interactions(article, user=request.user), status=status.HTTP_200_OK)


class NexusNewsLikeView(APIView):
    """POST / DELETE /api/nexus/news/<uuid:article_id>/like/ — Atomic article like/unlike."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, article_id):
        article = get_object_or_404(GlobalNewsArticle, id=article_id)
        return Response(toggle_article_like(article, request.user), status=status.HTTP_200_OK)

    def delete(self, request, article_id):
        article = get_object_or_404(GlobalNewsArticle, id=article_id)
        return Response(toggle_article_like(article, request.user, force_state=False), status=status.HTTP_200_OK)


class NexusNewsRepostView(APIView):
    """POST / DELETE /api/nexus/news/<uuid:article_id>/repost/ — Atomic article repost/unrepost."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, article_id):
        article = get_object_or_404(GlobalNewsArticle, id=article_id)
        return Response(toggle_article_repost(article, request.user), status=status.HTTP_200_OK)

    def delete(self, request, article_id):
        article = get_object_or_404(GlobalNewsArticle, id=article_id)
        return Response(toggle_article_repost(article, request.user, force_state=False), status=status.HTTP_200_OK)


class NexusNewsCommentsView(APIView):
    """GET / POST /api/nexus/news/<uuid:article_id>/comments/ — Cursor-paginated comments & creation."""

    def get_permissions(self):
        if self.request.method == "GET":
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated()]

    def get(self, request, article_id):
        article = get_object_or_404(GlobalNewsArticle, id=article_id)
        data = list_article_comments(
            article,
            cursor=request.query_params.get("cursor", ""),
            limit=int(request.query_params.get("limit", 20) or 20),
            sort=request.query_params.get("sort", "latest"),
            user=request.user,
        )
        return Response(data, status=status.HTTP_200_OK)

    def post(self, request, article_id):
        article = get_object_or_404(GlobalNewsArticle, id=article_id)
        content = request.data.get("content", "")
        parent_id = request.data.get("parent_id") or None
        try:
            comment = create_article_comment(article, request.user, content, parent_id=parent_id)
            return Response(comment, status=status.HTTP_201_CREATED)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class NexusNewsCommentReplyView(APIView):
    """POST /api/nexus/news/comments/<uuid:comment_id>/reply/ — Threaded reply to a comment."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, comment_id):
        parent = get_object_or_404(NewsArticleComment, id=comment_id, is_deleted=False, is_moderated=False)
        try:
            reply = create_article_comment(
                parent.article,
                request.user,
                request.data.get("content", ""),
                parent_id=str(parent.id),
            )
            return Response(reply, status=status.HTTP_201_CREATED)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class NexusNewsCommentLikeView(APIView):
    """POST /api/nexus/news/comments/<uuid:comment_id>/like/ — Atomic comment like/unlike."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, comment_id):
        comment = get_object_or_404(NewsArticleComment, id=comment_id, is_deleted=False, is_moderated=False)
        try:
            return Response(toggle_comment_like(comment, request.user), status=status.HTTP_200_OK)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class NexusNewsCommentDetailView(APIView):
    """PATCH / DELETE /api/nexus/news/comments/<uuid:comment_id>/ — Owner-only edit or delete."""
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, comment_id):
        comment = get_object_or_404(NewsArticleComment, id=comment_id)
        try:
            return Response(
                update_article_comment(comment, request.user, request.data.get("content", "")),
                status=status.HTTP_200_OK,
            )
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, comment_id):
        comment = get_object_or_404(NewsArticleComment, id=comment_id)
        try:
            return Response(delete_article_comment(comment, request.user), status=status.HTTP_200_OK)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)


class NexusNewsCommentReportView(APIView):
    """POST /api/nexus/news/comments/<uuid:comment_id>/report/ — Report inappropriate comment."""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, comment_id):
        comment = get_object_or_404(NewsArticleComment, id=comment_id, is_deleted=False)
        res = report_article_comment(
            comment,
            request.user,
            reason=request.data.get("reason", "other"),
            details=request.data.get("details", ""),
        )
        return Response(res, status=status.HTTP_201_CREATED)


class NexusNewsDiscussionSummaryView(APIView):
    """GET /api/nexus/news/<uuid:article_id>/discussion-summary/ — Grounded AI summary of actual user comments."""
    permission_classes = [permissions.AllowAny]

    def get(self, request, article_id):
        get_object_or_404(GlobalNewsArticle, id=article_id)
        return Response(get_discussion_summary(str(article_id)), status=status.HTTP_200_OK)


class NexusNewsOverviewView(APIView):
    """GET /api/nexus/news/overview/ — Common Global News Overview, developments, regional highlights & trending hashtags."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        if GlobalNewsArticle.objects.count() == 0:
            ingest_global_news()
        lang = request.query_params.get("lang", "")
        if not lang and request.user.is_authenticated:
            lang = getattr(request.user, "preferred_language", "en")
        data = get_global_news_overview(
            category=request.query_params.get("category", ""),
            country=request.query_params.get("country", ""),
            language=request.query_params.get("language", ""),
            lang=lang or "en",
        )
        return Response(data, status=status.HTTP_200_OK)


class NexusNewsHashtagsView(APIView):
    """GET /api/nexus/news/hashtags/ — Dynamically ranked trending news hashtags."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        limit = int(request.query_params.get("limit", 12) or 12)
        tags = get_trending_news_hashtags(
            limit=limit,
            category=request.query_params.get("category", ""),
            country=request.query_params.get("country", ""),
        )
        return Response({
            "hashtags": tags,
            "formula": "(article_count*2.0 + publisher_count*3.0 + cluster_count*2.5 + recent_24h*1.5) / ((avg_age_hours + 2.0)^0.5)",
        }, status=status.HTTP_200_OK)


class NexusNewsSportsView(APIView):
    """GET /api/nexus/news/sports/ — Live scores, fixtures, results, standings, sports news, transfers & videos."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        lang = request.query_params.get("lang", "")
        if not lang and request.user.is_authenticated:
            lang = getattr(request.user, "preferred_language", "en")
        data = get_sports_intelligence(
            sport=request.query_params.get("sport", ""),
            competition=request.query_params.get("competition", ""),
            status=request.query_params.get("status", ""),
            q=request.query_params.get("q", ""),
            womens_only=request.query_params.get("womens") == "true",
            lang=lang or "en",
            user=request.user,
        )
        return Response(data, status=status.HTTP_200_OK)


class NexusNewsWeatherView(APIView):
    """GET /api/nexus/news/weather/ — Real-time global weather conditions, forecasts, alerts & weather news."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        lang = request.query_params.get("lang", "")
        if not lang and request.user.is_authenticated:
            lang = getattr(request.user, "preferred_language", "en")
        data = get_weather_intelligence(
            region=request.query_params.get("region", ""),
            severe_only=request.query_params.get("severe") == "true",
            lang=lang or "en",
            user=request.user,
        )
        return Response(data, status=status.HTTP_200_OK)


class NexusNewsVideosView(APIView):
    """GET /api/nexus/news/videos/ — Verified publisher & sports video discovery feed."""
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        try:
            limit = max(1, min(int(request.query_params.get("limit", 20)), 50))
        except (TypeError, ValueError):
            limit = 20
        try:
            offset = max(0, int(request.query_params.get("offset", 0)))
        except (TypeError, ValueError):
            offset = 0
        data = get_video_intelligence(
            category=request.query_params.get("category", ""),
            video_type=request.query_params.get("video_type", ""),
            q=request.query_params.get("q", ""),
            limit=limit,
            offset=offset,
        )
        return Response(data, status=status.HTTP_200_OK)

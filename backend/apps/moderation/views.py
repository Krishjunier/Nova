from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, views, status
from rest_framework.response import Response
from apps.accounts.models import User
from .models import Report, Appeal
from .serializers import ReportSerializer, AppealSerializer
from .ratelimit import check_rate_limit
from .reputation import compute_account_reputation
from .safety import log_moderation_audit


class ReportCreateView(generics.CreateAPIView):
    """
    User Reporting System: report posts, accounts, or messages.
    Rate-limited to prevent reporting abuse.
    """
    serializer_class = ReportSerializer
    permission_classes = [permissions.IsAuthenticated]

    def create(self, request, *args, **kwargs):
        allowed, _, retry_after = check_rate_limit('create_report', str(request.user.id), limit=10, window_seconds=600)
        if not allowed:
            return Response(
                {'error': f'Too many reports submitted. Please wait {retry_after}s.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS
            )

        data = request.data.copy()
        # Auto-resolve reported_user from post if caller only passed post
        if data.get('post') and not data.get('reported_user'):
            from apps.posts.models import Post
            post_obj = Post.objects.filter(id=data['post']).first()
            if post_obj:
                data['reported_user'] = str(post_obj.author_id)

        serializer = self.get_serializer(data=data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        report = serializer.save()

        log_moderation_audit(
            actor_id=str(request.user.id),
            action='submit_report',
            target_type='report',
            target_id=str(report.id),
            details={'reason': report.reason, 'reported_user': str(report.reported_user_id)}
        )

        return Response(serializer.data, status=status.HTTP_201_CREATED)


class MyReportsListView(generics.ListAPIView):
    """Lists reports filed by the authenticated user."""
    serializer_class = ReportSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Report.objects.filter(reporter=self.request.user).select_related('reporter', 'reported_user', 'post')


class AccountReputationView(views.APIView):
    """Returns Account Reputation & Trust Score for the current user or a specified username."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, username=None):
        if username:
            target = get_object_or_404(User, username=username)
            rep = compute_account_reputation(target)
            if target != request.user and not request.user.is_staff:
                # Non-admin users only see public tier and score, not private factor details
                return Response({
                    'username': rep['username'],
                    'score': rep['score'],
                    'tier': rep['tier'],
                })
            return Response(rep)

        rep = compute_account_reputation(request.user)
        return Response(rep)


class AppealListCreateView(generics.ListCreateAPIView):
    """Allows users to submit appeals for moderation decisions and track their status."""
    serializer_class = AppealSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Appeal.objects.filter(appellant=self.request.user)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        appeal = serializer.save()

        log_moderation_audit(
            actor_id=str(request.user.id),
            action='submit_appeal',
            target_type='appeal',
            target_id=str(appeal.id),
            details={'post_id': str(appeal.post_id) if appeal.post_id else None}
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class AdminReportListView(generics.ListAPIView):
    """Admin Moderation Queue: lists reports for review (filterable by ?status=pending)."""
    serializer_class = ReportSerializer
    permission_classes = [permissions.IsAdminUser]

    def get_queryset(self):
        qs = Report.objects.all().select_related('reporter', 'reported_user', 'post')
        status_filter = self.request.query_params.get('status')
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs


class AdminReportResolveView(views.APIView):
    """
    Admin Moderation Enforcement Action:
    Separates automated detection from human review.
    Supported actions: 'dismiss', 'remove_content', 'warn_user', 'suspend_user'.
    """
    permission_classes = [permissions.IsAdminUser]

    def post(self, request, pk):
        report = get_object_or_404(Report, id=pk)
        action = request.data.get('action', 'dismiss')
        notes = request.data.get('notes', '')

        if action not in ('dismiss', 'remove_content', 'warn_user', 'suspend_user'):
            return Response({'error': 'Invalid moderation action.'}, status=status.HTTP_400_BAD_REQUEST)

        if action == 'dismiss':
            report.status = 'dismissed'
        else:
            report.status = 'reviewed'

        if action == 'remove_content' and report.post:
            report.post.is_deleted = True
            report.post.save(update_fields=['is_deleted'])
        elif action == 'suspend_user':
            report.reported_user.is_active = False
            report.reported_user.save(update_fields=['is_active'])

        report.resolution_notes = notes or f"Resolved via {action} by @{request.user.username}"
        report.save(update_fields=['status', 'resolution_notes'])

        log_moderation_audit(
            actor_id=str(request.user.id),
            action=f'admin_resolve_{action}',
            target_type='report',
            target_id=str(report.id),
            details={'notes': report.resolution_notes, 'reported_user': str(report.reported_user_id)}
        )

        return Response(ReportSerializer(report).data)


class AdminAppealListView(generics.ListAPIView):
    """Admin Appeal Queue."""
    serializer_class = AppealSerializer
    permission_classes = [permissions.IsAdminUser]

    def get_queryset(self):
        qs = Appeal.objects.all().select_related('appellant', 'report', 'post')
        status_filter = self.request.query_params.get('status')
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs


class AdminAppealDecideView(views.APIView):
    """
    Admin Appeal Decision:
    'approve' restores soft-deleted post / reactivates user; 'deny' upholds moderation.
    """
    permission_classes = [permissions.IsAdminUser]

    def post(self, request, pk):
        appeal = get_object_or_404(Appeal, id=pk)
        decision = request.data.get('decision')
        notes = request.data.get('admin_notes', '')

        if decision not in ('approve', 'deny'):
            return Response({'error': 'Decision must be "approve" or "deny".'}, status=status.HTTP_400_BAD_REQUEST)

        from django.utils import timezone
        appeal.status = 'approved' if decision == 'approve' else 'denied'
        appeal.admin_notes = notes
        appeal.reviewed_by = request.user
        appeal.resolved_at = timezone.now()

        restoration_notes = []
        if decision == 'approve':
            if appeal.post and appeal.post.is_deleted:
                appeal.post.is_deleted = False
                appeal.post.save(update_fields=['is_deleted'])
                restoration_notes.append('post_restored')
            if not appeal.appellant.is_active:
                appeal.appellant.is_active = True
                appeal.appellant.save(update_fields=['is_active'])
                restoration_notes.append('account_reactivated')
            if appeal.report and appeal.report.status == 'reviewed':
                appeal.report.status = 'dismissed'
                appeal.report.save(update_fields=['status'])
                restoration_notes.append('report_dismissed')
            appeal.restoration_result = ', '.join(restoration_notes) or 'approved_no_change'
        else:
            # Denied appeal does NOT alter the original moderation record
            appeal.restoration_result = 'upheld_original_decision'

        appeal.save(update_fields=['status', 'admin_notes', 'reviewed_by', 'resolved_at', 'restoration_result', 'updated_at'])

        log_moderation_audit(
            actor_id=str(request.user.id),
            action=f'admin_appeal_{decision}',
            target_type='appeal',
            target_id=str(appeal.id),
            details={'admin_notes': notes}
        )

        return Response(AppealSerializer(appeal).data)

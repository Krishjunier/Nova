from django.urls import path
from .views import (
    ReportCreateView,
    MyReportsListView,
    AccountReputationView,
    AppealListCreateView,
    AdminReportListView,
    AdminReportResolveView,
    AdminAppealListView,
    AdminAppealDecideView,
)

urlpatterns = [
    path('reports/', ReportCreateView.as_view(), name='report-create'),
    path('reports/mine/', MyReportsListView.as_view(), name='report-mine'),
    path('reputation/', AccountReputationView.as_view(), name='reputation-self'),
    path('reputation/<str:username>/', AccountReputationView.as_view(), name='reputation-user'),
    path('appeals/', AppealListCreateView.as_view(), name='appeal-list-create'),
    path('admin/reports/', AdminReportListView.as_view(), name='admin-report-list'),
    path('admin/reports/<uuid:pk>/resolve/', AdminReportResolveView.as_view(), name='admin-report-resolve'),
    path('admin/appeals/', AdminAppealListView.as_view(), name='admin-appeal-list'),
    path('admin/appeals/<uuid:pk>/decide/', AdminAppealDecideView.as_view(), name='admin-appeal-decide'),
]

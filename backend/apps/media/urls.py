from django.urls import path
from .views import MediaUploadView, MediaDetailView, MediaDownloadView

urlpatterns = [
    path('upload/', MediaUploadView.as_view(), name='media-upload'),
    path('<uuid:pk>/', MediaDetailView.as_view(), name='media-detail'),
    path('<uuid:pk>/download/', MediaDownloadView.as_view(), name='media-download'),
]

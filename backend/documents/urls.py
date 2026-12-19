from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from . import views

urlpatterns = [
    path('health/', views.health, name='health'),
    path('config/', views.config_view, name='config'),

    path('auth/guest/', views.GuestSessionView.as_view(), name='auth-guest'),
    path('auth/register/', views.RegisterView.as_view(), name='auth-register'),
    path('auth/token/', views.LoginView.as_view(), name='auth-token'),
    path('auth/token/refresh/', TokenRefreshView.as_view(), name='auth-token-refresh'),
    path('auth/me/', views.MeView.as_view(), name='auth-me'),

    path('documents/', views.DocumentListView.as_view(), name='document-list'),
    path('documents/upload/', views.DocumentUploadView.as_view(), name='document-upload'),
    path('documents/stats/', views.document_stats, name='document-stats'),
    path('documents/<int:pk>/', views.DocumentDetailView.as_view(), name='document-detail'),
    path('documents/<int:pk>/status/', views.document_status, name='document-status'),
    path('documents/<int:pk>/text/', views.document_text, name='document-text'),
    path('documents/<int:pk>/fields/', views.document_fields, name='document-fields'),
    path('documents/<int:pk>/autocorrect/', views.document_autocorrect, name='document-autocorrect'),
    path('documents/<int:pk>/reprocess/', views.ReprocessView.as_view(), name='document-reprocess'),
    path('documents/<int:pk>/export/', views.document_export, name='document-export'),
    path('documents/<int:pk>/file/<str:kind>/', views.document_file, name='document-file'),
]

from django.conf import settings
from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path, re_path
from django.views.generic import TemplateView


def health(request):
    """Dependency-free liveness probe for Render / Docker health checks."""
    return JsonResponse({'status': 'healthy'})


urlpatterns = [
    path('health/', health),
    path('admin/', admin.site.urls),
    path('api/', include('documents.urls')),
]

# Single-container deploy: WhiteNoise serves the React build's files
# (WHITENOISE_ROOT); every other non-API path is a client-side route.
if (settings.FRONTEND_DIST_DIR / 'index.html').exists():
    urlpatterns += [re_path(r'^(?!api/|admin/|static/|health).*$', TemplateView.as_view(template_name='index.html'))]

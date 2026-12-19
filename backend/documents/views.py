import logging
import mimetypes
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.models import User
from django.db.models import Avg, Count, Q, Sum
from django.http import FileResponse, Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView

from .models import Document
from .serializers import (
    GUEST_PREFIX,
    AutocorrectSerializer,
    CorrectionSerializer,
    DocumentDetailSerializer,
    DocumentListSerializer,
    DocumentStatusSerializer,
    ExportSerializer,
    FieldsSerializer,
    RegisterSerializer,
    ReprocessSerializer,
    UploadSerializer,
    UserSerializer,
    default_title,
)
from .services.correction_service import save_text, verify_fields
from .services.export_service import ExportError, export_document
from .services.file_security import MAX_FILE_SIZE
from .services.ocr import configured_engine_name
from .services.ocr.tesseract_engine import LANGUAGE_LABELS, installed_languages
from .services.ocr_cleanup import autocorrect_text
from .tasks import recover_stale, start_job

logger = logging.getLogger(__name__)


def _tokens(user):
    refresh = RefreshToken.for_user(user)
    return {'access': str(refresh.access_token), 'refresh': str(refresh), 'user': UserSerializer(user).data}


def purge_expired_guests(hours=None):
    """Delete guest accounts (and their documents and files) older than the retention window."""
    hours = hours or settings.GUEST_RETENTION_HOURS
    cutoff = timezone.now() - timedelta(hours=hours)
    expired = User.objects.filter(username__startswith=GUEST_PREFIX, date_joined__lt=cutoff)
    count = 0
    for user in expired.iterator():
        for document in user.documents.all():
            document.delete()  # per-object delete so the file clean-up signal runs
        user.delete()
        count += 1
    return count


# ---------------------------------------------------------------------------
# System
# ---------------------------------------------------------------------------

@api_view(['GET'])
@permission_classes([AllowAny])
def health(request):
    return Response({'status': 'healthy', 'service': 'docuscan-api'})


@api_view(['GET'])
@permission_classes([AllowAny])
def config_view(request):
    """What this server can do; the upload page builds its options from this."""
    codes = installed_languages() or ('en',)
    return Response({
        'engine': configured_engine_name(),
        'languages': [{'code': code, 'label': LANGUAGE_LABELS.get(code, code)} for code in codes],
        'max_upload_mb': MAX_FILE_SIZE // (1024 * 1024),
        'max_pdf_pages': int(getattr(settings, 'OCR_MAX_PDF_PAGES', 10)),
        'guest_retention_hours': settings.GUEST_RETENTION_HOURS,
    })


# ---------------------------------------------------------------------------
# Accounts
# ---------------------------------------------------------------------------

class GuestSessionView(APIView):
    """Create a throwaway account so visitors can try the app without signing up."""
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'guest'

    def post(self, request):
        purge_expired_guests()
        user = User(username=f'{GUEST_PREFIX}{secrets.token_hex(5)}')
        user.set_unusable_password()
        user.save()
        return Response(_tokens(user), status=status.HTTP_201_CREATED)


class RegisterView(APIView):
    """Sign up. A signed-in guest is converted in place, keeping their documents."""
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = request.user if request.user.is_authenticated and request.user.username.startswith(GUEST_PREFIX) else User()
        user.username = data['username']
        user.email = data.get('email', '')
        user.set_password(data['password'])
        user.date_joined = timezone.now()
        user.save()
        return Response(_tokens(user), status=status.HTTP_201_CREATED)


class LoginView(TokenObtainPairView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data)


# ---------------------------------------------------------------------------
# Documents
# ---------------------------------------------------------------------------

def _user_documents(request):
    return Document.objects.filter(user=request.user)


def _get_document(request, pk):
    return get_object_or_404(_user_documents(request), pk=pk)


class DocumentListView(generics.ListAPIView):
    serializer_class = DocumentListSerializer

    def get_queryset(self):
        queryset = _user_documents(self.request)
        recover_stale(queryset)
        params = self.request.query_params
        search = params.get('search', '').strip()
        if search:
            queryset = queryset.filter(
                Q(title__icontains=search) | Q(extracted_text__icontains=search) | Q(corrected_text__icontains=search)
            )
        if params.get('status') and params['status'] != 'all':
            queryset = queryset.filter(status=params['status'])
        if params.get('type') and params['type'] != 'all':
            queryset = queryset.filter(document_type=params['type'])
        return queryset.defer('ocr_results', 'pages_data', 'document_data', 'quality_metrics')


class DocumentUploadView(APIView):
    parser_classes = [MultiPartParser, FormParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'upload'

    def post(self, request):
        serializer = UploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        upload = serializer.validated_data['file']
        document = Document.objects.create(
            user=request.user,
            title=default_title(upload.name),
            original_filename=upload.name[:255],
            uploaded_file=upload,
            ocr_languages=serializer.validated_data['languages'],
        )
        start_job(document)
        document.refresh_from_db()
        return Response(DocumentDetailSerializer(document).data, status=status.HTTP_201_CREATED)


class DocumentDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = DocumentDetailSerializer
    http_method_names = ['get', 'patch', 'delete']

    def get_queryset(self):
        return _user_documents(self.request)

    def partial_update(self, request, *args, **kwargs):
        document = self.get_object()
        title = str(request.data.get('title', '')).strip()
        if not title:
            return Response({'title': ['Title cannot be empty.']}, status=status.HTTP_400_BAD_REQUEST)
        document.title = title[:255]
        document.save(update_fields=['title', 'updated_at'])
        return Response(DocumentDetailSerializer(document).data)


@api_view(['GET'])
def document_status(request, pk):
    queryset = _user_documents(request).filter(pk=pk)
    recover_stale(queryset)
    document = get_object_or_404(queryset)
    return Response(DocumentStatusSerializer(document).data)


@api_view(['GET'])
def document_stats(request):
    queryset = _user_documents(request)
    recover_stale(queryset)
    counts = dict(queryset.values_list('status').annotate(n=Count('id')))
    completed = queryset.filter(status='completed')
    aggregates = completed.aggregate(
        confidence=Avg('average_confidence'), seconds=Avg('processing_duration'), pages=Sum('page_count'),
    )
    return Response({
        'total': sum(counts.values()),
        'completed': counts.get('completed', 0),
        'processing': counts.get('processing', 0) + counts.get('queued', 0),
        'failed': counts.get('failed', 0),
        'pages_processed': aggregates['pages'] or 0,
        'average_confidence': round(aggregates['confidence'], 4) if aggregates['confidence'] is not None else None,
        'average_seconds': round(aggregates['seconds'], 2) if aggregates['seconds'] is not None else None,
        'by_type': dict(completed.values_list('document_type').annotate(n=Count('id'))),
    })


class ReprocessView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'upload'

    def post(self, request, pk):
        document = _get_document(request, pk)
        serializer = ReprocessSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if serializer.validated_data.get('languages'):
            document.ocr_languages = serializer.validated_data['languages']
            document.save(update_fields=['ocr_languages', 'updated_at'])
        start_job(document)
        document.refresh_from_db()
        return Response(DocumentStatusSerializer(document).data)


@api_view(['PUT'])
def document_text(request, pk):
    document = _get_document(request, pk)
    if document.status != 'completed':
        return Response({'detail': 'The document is still being processed.'}, status=status.HTTP_409_CONFLICT)
    serializer = CorrectionSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    save_text(document, serializer.validated_data['text'])
    return Response(DocumentDetailSerializer(document).data)


@api_view(['PATCH'])
def document_fields(request, pk):
    document = _get_document(request, pk)
    serializer = FieldsSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        verify_fields(document, serializer.validated_data['fields'])
    except ValueError as exc:
        return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(DocumentDetailSerializer(document).data)


@api_view(['POST'])
def document_autocorrect(request, pk):
    _get_document(request, pk)
    serializer = AutocorrectSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    corrected, changes = autocorrect_text(serializer.validated_data['text'])
    return Response({'text': corrected, 'changes': changes})


@api_view(['POST'])
def document_export(request, pk):
    document = _get_document(request, pk)
    serializer = ExportSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        content, filename, content_type = export_document(
            document, serializer.validated_data['format'], serializer.validated_data['mode'],
        )
    except FileNotFoundError as exc:
        return Response({'detail': str(exc)}, status=status.HTTP_410_GONE)
    except ExportError as exc:
        return Response({'detail': str(exc)}, status=status.HTTP_409_CONFLICT)
    response = HttpResponse(content, content_type=content_type)
    response['Content-Disposition'] = f'attachment; filename="{filename}"'
    response['Access-Control-Expose-Headers'] = 'Content-Disposition'
    return response


@api_view(['GET'])
def document_file(request, pk, kind):
    """Original upload or enhanced page image, only for the document's owner."""
    document = _get_document(request, pk)
    field = {'original': document.uploaded_file, 'preview': document.processed_file}.get(kind)
    if not field:
        raise Http404('File not found.')
    try:
        handle = field.open('rb')
    except (FileNotFoundError, OSError, ValueError):
        raise Http404('The file is no longer in storage.')
    content_type = mimetypes.guess_type(field.name)[0] or 'application/octet-stream'
    response = FileResponse(handle, content_type=content_type)
    response['Cache-Control'] = 'private, max-age=3600'
    return response

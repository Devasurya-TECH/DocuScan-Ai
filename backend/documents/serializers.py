from pathlib import Path

from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers

from .models import Document
from .services.file_security import validate_file_security
from .services.ocr.tesseract_engine import LANGUAGE_CODES

GUEST_PREFIX = 'guest_'


# ---------------------------------------------------------------------------
# Accounts
# ---------------------------------------------------------------------------

class UserSerializer(serializers.ModelSerializer):
    is_guest = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ('id', 'username', 'email', 'date_joined', 'is_guest')
        read_only_fields = fields

    def get_is_guest(self, user):
        return user.username.startswith(GUEST_PREFIX)


class RegisterSerializer(serializers.Serializer):
    username = serializers.RegexField(r'^[\w.@+-]{3,150}$', error_messages={
        'invalid': 'Use 3-150 letters, digits or @ . + - _ characters.',
    })
    email = serializers.EmailField(required=False, allow_blank=True)
    password = serializers.CharField(write_only=True, style={'input_type': 'password'})

    def validate_username(self, value):
        if value.lower().startswith(GUEST_PREFIX):
            raise serializers.ValidationError('Usernames starting with "guest_" are reserved.')
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError('This username is already taken.')
        return value

    def validate(self, attrs):
        candidate = User(username=attrs['username'], email=attrs.get('email', ''))
        validate_password(attrs['password'], user=candidate)
        return attrs


# ---------------------------------------------------------------------------
# Documents
# ---------------------------------------------------------------------------

def _languages_field(value):
    codes = [code.strip().lower() for code in (value or '').split(',') if code.strip()]
    unknown = [code for code in codes if code not in LANGUAGE_CODES]
    if unknown:
        raise serializers.ValidationError(f'Unsupported OCR language: {", ".join(unknown)}')
    if len(codes) > 3:
        raise serializers.ValidationError('Choose at most three OCR languages.')
    return ','.join(dict.fromkeys(codes)) or 'en'


class UploadSerializer(serializers.Serializer):
    file = serializers.FileField()
    languages = serializers.CharField(required=False, allow_blank=True, default='en')

    def validate_file(self, value):
        validate_file_security(value)
        return value

    def validate_languages(self, value):
        return _languages_field(value)


class ReprocessSerializer(serializers.Serializer):
    languages = serializers.CharField(required=False, allow_blank=True)

    def validate_languages(self, value):
        return _languages_field(value) if value else ''


class DocumentListSerializer(serializers.ModelSerializer):
    text_preview = serializers.SerializerMethodField()
    file_type = serializers.CharField(read_only=True)

    class Meta:
        model = Document
        fields = (
            'id', 'title', 'original_filename', 'file_type', 'status', 'progress_stage',
            'progress_percent', 'text_preview', 'average_confidence', 'document_type',
            'page_count', 'processing_duration', 'created_at', 'updated_at',
        )
        read_only_fields = fields

    def get_text_preview(self, document):
        return ' '.join(document.effective_text.split())[:180]


class DocumentDetailSerializer(serializers.ModelSerializer):
    file_type = serializers.CharField(read_only=True)
    text = serializers.CharField(source='effective_text', read_only=True)
    has_corrections = serializers.SerializerMethodField()
    has_preview = serializers.SerializerMethodField()
    pages = serializers.SerializerMethodField()
    overlay = serializers.SerializerMethodField()

    class Meta:
        model = Document
        fields = (
            'id', 'title', 'original_filename', 'file_type', 'status', 'progress_stage',
            'progress_percent', 'failure_reason', 'text', 'extracted_text', 'has_corrections',
            'average_confidence', 'ocr_engine', 'processing_strategy', 'ocr_languages',
            'quality_metrics', 'boundary_detected', 'processing_duration', 'page_count',
            'document_type', 'document_data', 'has_preview', 'pages', 'overlay',
            'created_at', 'updated_at',
        )
        read_only_fields = fields

    def get_has_corrections(self, document):
        return document.corrected_text is not None and document.corrected_text != (document.extracted_text or '')

    def get_has_preview(self, document):
        return bool(document.processed_file)

    def get_pages(self, document):
        return [{
            'page': page.get('page'),
            'source': page.get('source'),
            'char_count': page.get('char_count', 0),
            'mean_confidence': page.get('mean_confidence'),
            'strategy': page.get('strategy'),
        } for page in document.pages_data or []]

    def get_overlay(self, document):
        """Word boxes for page 1, in the coordinates of the preview image."""
        first = next((page for page in document.pages_data or [] if page.get('page') == 1), None)
        if not first or first.get('source') != 'ocr':
            return None
        return {
            'width': first['width'],
            'height': first['height'],
            'words': [
                {'text': w['text'], 'confidence': w['confidence'], 'box': w['box']}
                for w in document.ocr_results or [] if w.get('page') == 1
            ],
        }


class DocumentStatusSerializer(serializers.ModelSerializer):
    class Meta:
        model = Document
        fields = ('id', 'status', 'progress_stage', 'progress_percent', 'failure_reason', 'updated_at')
        read_only_fields = fields


class CorrectionSerializer(serializers.Serializer):
    text = serializers.CharField(allow_blank=True, max_length=500_000, trim_whitespace=False)


class FieldsSerializer(serializers.Serializer):
    fields = serializers.DictField(child=serializers.CharField(allow_blank=True, max_length=200))


class ExportSerializer(serializers.Serializer):
    format = serializers.ChoiceField(choices=('txt', 'docx', 'pdf'))
    mode = serializers.ChoiceField(choices=('searchable', 'clean'), default='clean')


class AutocorrectSerializer(serializers.Serializer):
    text = serializers.CharField(allow_blank=True, max_length=500_000, trim_whitespace=False)


def default_title(filename):
    return Path(filename or 'Document').stem[:255] or 'Document'

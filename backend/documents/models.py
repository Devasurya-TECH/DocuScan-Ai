import uuid
from pathlib import Path

from django.contrib.auth.models import User
from django.db import models
from django.db.models.signals import post_delete
from django.dispatch import receiver


def upload_path(instance, filename):
    """Random storage names: no personal file names in URLs, no collisions."""
    return f'uploads/{uuid.uuid4().hex}{Path(filename).suffix.lower()}'


def processed_path(instance, filename):
    return f'processed/{uuid.uuid4().hex}.png'


class Document(models.Model):
    STATUS_CHOICES = [
        ('queued', 'Queued'),
        ('processing', 'Processing'),
        ('completed', 'Completed'),
        ('failed', 'Failed'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='documents')
    title = models.CharField(max_length=255, blank=True, default='')
    original_filename = models.CharField(max_length=255, blank=True, default='')
    uploaded_file = models.FileField(upload_to=upload_path)
    processed_file = models.FileField(upload_to=processed_path, blank=True, null=True)
    ocr_languages = models.CharField(max_length=64, blank=True, default='en')

    # Job state. ``updated_at`` doubles as a heartbeat while processing.
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='queued')
    job_id = models.CharField(max_length=64, blank=True, default='')
    progress_stage = models.CharField(max_length=64, blank=True, default='')
    progress_percent = models.IntegerField(default=0)
    failure_reason = models.TextField(blank=True, default='')

    # OCR output
    extracted_text = models.TextField(blank=True, null=True)
    corrected_text = models.TextField(blank=True, null=True)
    ocr_results = models.JSONField(default=list, blank=True)      # word boxes, all pages
    pages_data = models.JSONField(default=list, blank=True)       # per-page lines and metadata
    average_confidence = models.FloatField(blank=True, null=True)
    ocr_engine = models.CharField(max_length=80, blank=True, default='')
    processing_strategy = models.CharField(max_length=80, blank=True, default='')
    quality_metrics = models.JSONField(default=dict, blank=True)
    boundary_detected = models.BooleanField(default=False)
    processing_duration = models.FloatField(blank=True, null=True)
    is_multipage = models.BooleanField(default=False)
    page_count = models.IntegerField(default=1)

    # Document understanding (type, key fields, line items)
    document_type = models.CharField(max_length=60, blank=True, default='')
    document_data = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['user', '-created_at']),
            models.Index(fields=['status', 'updated_at']),
        ]

    def __str__(self):
        return f'{self.title or f"Document {self.pk}"} ({self.status})'

    @property
    def effective_text(self):
        return self.corrected_text if self.corrected_text is not None else (self.extracted_text or '')

    @property
    def file_type(self):
        return 'pdf' if self.uploaded_file.name.lower().endswith('.pdf') else 'image'


@receiver(post_delete, sender=Document)
def delete_document_files(sender, instance, **kwargs):
    """Deleting a document also removes its files from storage."""
    for field in (instance.uploaded_file, instance.processed_file):
        if field and field.name:
            try:
                field.storage.delete(field.name)
            except Exception:  # storage already gone; nothing useful to do
                pass

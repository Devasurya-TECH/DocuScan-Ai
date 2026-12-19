"""Background OCR jobs.

Two execution modes, chosen by settings:

* ``USE_CELERY = True``: jobs go to a Celery worker through Redis
  (docker-compose deployment, scales across processes and machines).
* otherwise: an in-process ``ThreadPoolExecutor`` with ``OCR_WORKERS`` threads
  (default 1). This is the free-tier mode: a single web container, no Redis.
  One worker means uploads queue up instead of competing for 512 MB of RAM.

Either way the upload request returns immediately and the browser polls
``/status/``. Every progress update touches ``updated_at``; a job whose
heartbeat stops for ``STALE_AFTER_SECONDS`` (server restart, out-of-memory
kill) is marked failed so the user can retry instead of waiting forever.
"""

from __future__ import annotations

import logging
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.db import close_old_connections
from django.utils import timezone

from .models import Document
from .services.document_processing import ProcessingCancelled, process_document

logger = logging.getLogger(__name__)

STALE_AFTER_SECONDS = 180

_executor = None
_executor_lock = threading.Lock()
_active_lock = threading.Lock()
_active_jobs: set[str] = set()


def _get_executor():
    global _executor
    with _executor_lock:
        if _executor is None:
            _executor = ThreadPoolExecutor(max_workers=settings.OCR_WORKERS, thread_name_prefix='ocr')
        return _executor


def is_job_active(job_id: str) -> bool:
    with _active_lock:
        return job_id in _active_jobs


def start_job(document: Document, languages: str | None = None) -> str:
    """Queue OCR for ``document``. Returns the new job id."""
    job_id = uuid.uuid4().hex
    Document.objects.filter(pk=document.pk).update(
        status='queued', job_id=job_id, progress_stage='queued', progress_percent=2,
        failure_reason='', updated_at=timezone.now(),
    )
    if settings.OCR_RUN_INLINE:          # tests: run synchronously
        run_job(document.pk, job_id, languages)
    elif settings.USE_CELERY:
        process_document_task.delay(document.pk, job_id, languages)
    else:
        with _active_lock:
            _active_jobs.add(job_id)
        _get_executor().submit(_run_in_thread, document.pk, job_id, languages)
    return job_id


def _run_in_thread(document_id, job_id, languages):
    try:
        run_job(document_id, job_id, languages)
    finally:
        with _active_lock:
            _active_jobs.discard(job_id)
        close_old_connections()


def run_job(document_id: int, job_id: str, languages: str | None = None) -> str:
    """Process one document. Safe to call from a thread or a Celery worker."""
    close_old_connections()
    document = Document.objects.filter(pk=document_id, job_id=job_id).first()
    if document is None:
        return 'superseded'

    def progress(stage, percent):
        # Conditional update = heartbeat + cancellation check in one query.
        updated = Document.objects.filter(pk=document_id, job_id=job_id).update(
            status='processing', progress_stage=stage[:64], progress_percent=percent, updated_at=timezone.now(),
        )
        if not updated:
            raise ProcessingCancelled()

    try:
        progress('starting', 5)
        codes = [code for code in (languages or document.ocr_languages or 'en').split(',') if code]
        process_document(document, languages=codes, on_progress=progress)
        close_old_connections()
        if not Document.objects.filter(pk=document_id, job_id=job_id).exists():
            raise ProcessingCancelled()
        document.status = 'completed'
        document.progress_stage = 'completed'
        document.progress_percent = 100
        document.failure_reason = ''
        document.save()
        logger.info('Document %s processed in %.2fs', document_id, document.processing_duration or 0)
        return 'completed'
    except ProcessingCancelled:
        logger.info('Document %s job %s was cancelled or superseded.', document_id, job_id)
        return 'cancelled'
    except Exception as exc:  # report any failure to the user instead of hanging
        if isinstance(exc, (ValueError, FileNotFoundError)):
            logger.warning('Document %s failed: %s', document_id, exc)
        else:
            logger.exception('Document %s failed', document_id)
        close_old_connections()
        Document.objects.filter(pk=document_id, job_id=job_id).update(
            status='failed', progress_stage='failed', failure_reason=_friendly_error(exc), updated_at=timezone.now(),
        )
        return 'failed'


def _friendly_error(exc: Exception) -> str:
    if isinstance(exc, (ValueError, FileNotFoundError)):
        return str(exc)[:500]
    return 'Text extraction failed unexpectedly. Please try again, or upload a clearer image.'


def recover_stale(queryset) -> int:
    """Mark jobs whose heartbeat stopped as failed. Returns how many."""
    cutoff = timezone.now() - timedelta(seconds=STALE_AFTER_SECONDS)
    stale = queryset.filter(status__in=('queued', 'processing'), updated_at__lt=cutoff)
    with _active_lock:
        active = set(_active_jobs)
    if active:
        stale = stale.exclude(job_id__in=active)
    return stale.update(
        status='failed', progress_stage='failed', updated_at=timezone.now(),
        failure_reason='Processing was interrupted (the server restarted or ran out of memory). Click Reprocess to try again.',
    )


@shared_task(name='documents.process_document')
def process_document_task(document_id, job_id, languages=None):
    return run_job(document_id, job_id, languages)

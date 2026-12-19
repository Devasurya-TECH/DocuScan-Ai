"""API tests: accounts, isolation, the upload -> OCR -> edit -> export flow."""

import io
import shutil
import tempfile
import unittest
import zipfile
from datetime import timedelta

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from documents.models import Document

from .helpers import TESSERACT, digital_pdf_bytes, photo_bytes, png_bytes, scanned_pdf_bytes

TEMP_MEDIA = tempfile.mkdtemp(prefix='docuscan-test-media-')


def tearDownModule():
    shutil.rmtree(TEMP_MEDIA, ignore_errors=True)


@override_settings(MEDIA_ROOT=TEMP_MEDIA)
class ApiTestCase(TestCase):
    def guest_client(self):
        client = APIClient()
        response = client.post('/api/auth/guest/')
        self.assertEqual(response.status_code, 201)
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")
        client.user_id = response.data['user']['id']
        return client

    def upload(self, client, data, name, languages='en'):
        return client.post('/api/documents/upload/', {
            'file': SimpleUploadedFile(name, data), 'languages': languages,
        }, format='multipart')


class AccountTests(ApiTestCase):
    def test_guest_session_and_profile(self):
        client = self.guest_client()
        me = client.get('/api/auth/me/')
        self.assertEqual(me.status_code, 200)
        self.assertTrue(me.data['is_guest'])

    def test_register_converts_guest_and_keeps_documents(self):
        client = self.guest_client()
        guest = User.objects.get(pk=client.user_id)
        Document.objects.create(user=guest, title='kept', uploaded_file=SimpleUploadedFile('a.png', png_bytes()))
        response = client.post('/api/auth/register/', {'username': 'deva', 'password': 'strong-pass-2027'})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['user']['id'], guest.pk)
        self.assertFalse(response.data['user']['is_guest'])
        login = APIClient().post('/api/auth/token/', {'username': 'deva', 'password': 'strong-pass-2027'})
        self.assertEqual(login.status_code, 200)
        self.assertEqual(Document.objects.get(title='kept').user_id, guest.pk)

    def test_reserved_and_weak_registrations_rejected(self):
        client = APIClient()
        self.assertEqual(client.post('/api/auth/register/', {'username': 'guest_x', 'password': 'strong-pass-2027'}).status_code, 400)
        self.assertEqual(client.post('/api/auth/register/', {'username': 'meera', 'password': '123'}).status_code, 400)

    def test_expired_guests_are_purged(self):
        old = User.objects.create(username='guest_old', date_joined=timezone.now() - timedelta(days=3))
        Document.objects.create(user=old, uploaded_file=SimpleUploadedFile('a.png', png_bytes()))
        self.guest_client()  # creating a guest triggers the purge
        self.assertFalse(User.objects.filter(username='guest_old').exists())
        self.assertEqual(Document.objects.count(), 0)


class AccessControlTests(ApiTestCase):
    def test_anonymous_requests_are_rejected(self):
        client = APIClient()
        self.assertEqual(client.get('/api/documents/').status_code, 401)
        self.assertEqual(self.upload(client, png_bytes(), 'a.png').status_code, 401)

    def test_users_cannot_see_each_others_documents(self):
        owner, stranger = self.guest_client(), self.guest_client()
        document = Document.objects.create(user=User.objects.get(pk=owner.user_id),
                                           uploaded_file=SimpleUploadedFile('a.png', png_bytes()))
        for url in (f'/api/documents/{document.pk}/', f'/api/documents/{document.pk}/status/',
                    f'/api/documents/{document.pk}/file/original/'):
            self.assertEqual(stranger.get(url).status_code, 404, url)
        self.assertEqual(stranger.delete(f'/api/documents/{document.pk}/').status_code, 404)
        self.assertEqual(len(stranger.get('/api/documents/').data['results']), 0)

    def test_rejects_spoofed_and_unsupported_files(self):
        client = self.guest_client()
        self.assertEqual(self.upload(client, b'MZ\x90\x00 fake exe', 'invoice.png').status_code, 400)
        self.assertEqual(self.upload(client, b'hello', 'notes.txt').status_code, 400)
        self.assertEqual(self.upload(client, png_bytes(), 'a.png', languages='xx').status_code, 400)

    def test_public_config(self):
        response = APIClient().get('/api/config/')
        self.assertEqual(response.status_code, 200)
        self.assertIn('languages', response.data)


class JobRecoveryTests(ApiTestCase):
    def test_stale_jobs_are_marked_failed(self):
        client = self.guest_client()
        document = Document.objects.create(user=User.objects.get(pk=client.user_id), status='processing',
                                           job_id='lost', uploaded_file=SimpleUploadedFile('a.png', png_bytes()))
        Document.objects.filter(pk=document.pk).update(updated_at=timezone.now() - timedelta(minutes=10))
        response = client.get(f'/api/documents/{document.pk}/status/')
        self.assertEqual(response.data['status'], 'failed')
        self.assertIn('Reprocess', response.data['failure_reason'])

    def test_unreadable_image_fails_with_a_clear_reason(self):
        client = self.guest_client()
        broken = png_bytes()[:200]  # valid PNG signature, truncated body
        response = self.upload(client, broken, 'broken.png')
        self.assertEqual(response.status_code, 201)
        document = Document.objects.get(pk=response.data['id'])
        self.assertEqual(document.status, 'failed')
        self.assertIn('could not be decoded', document.failure_reason)


@unittest.skipUnless(TESSERACT, 'Tesseract is not installed')
class OcrFlowTests(ApiTestCase):
    def test_photo_upload_edit_and_export(self):
        client = self.guest_client()
        response = self.upload(client, photo_bytes(), 'bakery receipt.jpg')
        self.assertEqual(response.status_code, 201)
        document_id = response.data['id']

        detail = client.get(f'/api/documents/{document_id}/').data
        self.assertEqual(detail['status'], 'completed', detail.get('failure_reason'))
        self.assertIn('CORNER BAKERY', detail['text'])
        self.assertEqual(detail['document_type'], 'receipt')
        self.assertEqual(detail['document_data']['fields']['total']['value'], 6.21)
        self.assertTrue(detail['overlay']['words'])
        self.assertTrue(detail['has_preview'])
        self.assertEqual(client.get(f'/api/documents/{document_id}/file/preview/')['Content-Type'], 'image/png')
        self.assertEqual(client.get(f'/api/documents/{document_id}/file/original/')['Content-Type'], 'image/jpeg')

        corrected = detail['text'].replace('CORNER BAKERY', 'CORNER BAKERY & CAFE')
        saved = client.put(f'/api/documents/{document_id}/text/', {'text': corrected}, format='json')
        self.assertTrue(saved.data['has_corrections'])

        txt = client.post(f'/api/documents/{document_id}/export/', {'format': 'txt'}, format='json')
        self.assertEqual(txt.status_code, 200)
        self.assertIn('CORNER BAKERY & CAFE', txt.content.decode())
        self.assertIn('bakery receipt.txt', txt['Content-Disposition'])

        docx = client.post(f'/api/documents/{document_id}/export/', {'format': 'docx'}, format='json')
        with zipfile.ZipFile(io.BytesIO(docx.content)) as archive:
            self.assertIn('BAKERY &amp; CAFE', archive.read('word/document.xml').decode())

        for mode in ('clean', 'searchable'):
            pdf = client.post(f'/api/documents/{document_id}/export/', {'format': 'pdf', 'mode': mode}, format='json')
            self.assertEqual(pdf.status_code, 200, mode)
            self.assertTrue(pdf.content.startswith(b'%PDF'))
            from pypdf import PdfReader
            text = PdfReader(io.BytesIO(pdf.content)).pages[0].extract_text()
            self.assertIn('CAFE', text, f'{mode} PDF should carry the corrected text')

    def test_digital_pdf_uses_text_layer(self):
        client = self.guest_client()
        response = self.upload(client, digital_pdf_bytes(), 'report.pdf')
        document = Document.objects.get(pk=response.data['id'])
        self.assertEqual(document.status, 'completed', document.failure_reason)
        self.assertEqual(document.ocr_engine, 'pdf-text-layer')
        self.assertIn('Revenue grew by twelve percent', document.extracted_text)
        searchable = client.post(f'/api/documents/{document.pk}/export/', {'format': 'pdf', 'mode': 'searchable'}, format='json')
        with document.uploaded_file.open('rb') as handle:
            self.assertEqual(searchable.content, handle.read())

    def test_scanned_pdf_is_ocrd_and_gets_a_text_layer(self):
        client = self.guest_client()
        response = self.upload(client, scanned_pdf_bytes(), 'scan.pdf')
        document = Document.objects.get(pk=response.data['id'])
        self.assertEqual(document.status, 'completed', document.failure_reason)
        self.assertEqual(document.pages_data[0]['source'], 'ocr')
        self.assertIn('BAKERY', document.extracted_text)
        searchable = client.post(f'/api/documents/{document.pk}/export/', {'format': 'pdf', 'mode': 'searchable'}, format='json')
        from pypdf import PdfReader
        self.assertIn('BAKERY', PdfReader(io.BytesIO(searchable.content)).pages[0].extract_text())

    def test_reprocess_and_delete_removes_files(self):
        client = self.guest_client()
        document_id = self.upload(client, png_bytes(), 'scan.png').data['id']
        reprocessed = client.post(f'/api/documents/{document_id}/reprocess/', {'languages': 'en,hi'}, format='json')
        self.assertEqual(reprocessed.status_code, 200)
        document = Document.objects.get(pk=document_id)
        self.assertEqual(document.status, 'completed')
        self.assertEqual(document.ocr_languages, 'en,hi')
        storage, names = document.uploaded_file.storage, [document.uploaded_file.name, document.processed_file.name]
        self.assertEqual(client.delete(f'/api/documents/{document_id}/').status_code, 204)
        self.assertFalse(any(storage.exists(name) for name in names))

    def test_stats_and_search(self):
        client = self.guest_client()
        self.upload(client, png_bytes(), 'one.png')
        stats = client.get('/api/documents/stats/').data
        self.assertEqual(stats['total'], 1)
        self.assertEqual(stats['completed'], 1)
        self.assertEqual(len(client.get('/api/documents/?search=bakery').data['results']), 1)
        self.assertEqual(len(client.get('/api/documents/?search=zebra').data['results']), 0)

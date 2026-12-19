"""Unit tests for the OCR pipeline pieces (no database)."""

import unittest

import cv2
import numpy as np
from django.test import SimpleTestCase

from documents.services.document_understanding import understand_document
from documents.services.image_processing import find_document_quad, load_image_bytes, page_capture
from documents.services.ocr_cleanup import autocorrect_text
from documents.services.ocr_evaluation import bag_of_words_f1, error_rate
from documents.services.ocr_pipeline import compose_text, group_lines, has_text_columns, recognise_page

from .helpers import TESSERACT, photo_bytes, png_bytes


def _word(text, box, line, confidence=0.95):
    return {'text': text, 'confidence': confidence, 'box': box, 'line': line}


class PageDetectionTests(SimpleTestCase):
    def test_finds_and_flattens_a_photographed_page(self):
        image = load_image_bytes(photo_bytes())
        quad = find_document_quad(image)
        self.assertIsNotNone(quad)
        flat, capture = page_capture(image)
        self.assertEqual(capture['mode'], 'perspective_corrected')
        # The flattened page is roughly the original 900x1100 portrait shape.
        self.assertAlmostEqual(flat.shape[0] / flat.shape[1], 1100 / 900, delta=0.12)

    def test_full_frame_scan_is_not_cropped(self):
        image = load_image_bytes(png_bytes())
        flat, capture = page_capture(image)
        self.assertEqual(capture['mode'], 'full_frame')
        self.assertEqual(flat.shape, image.shape)

    def test_rejects_non_images(self):
        with self.assertRaises(ValueError):
            load_image_bytes(b'not an image at all')


class TextCompositionTests(SimpleTestCase):
    def test_words_on_one_line_are_joined_and_wide_gaps_kept(self):
        words = [
            _word('Bread', [10, 10, 70, 30], 'b1-p1-l1'),
            _word('Loaf', [80, 10, 130, 30], 'b1-p1-l1'),
            _word('3.50', [400, 10, 450, 30], 'b1-p1-l1'),
            _word('TOTAL', [10, 40, 80, 60], 'b1-p1-l2'),
        ]
        lines = group_lines(words)
        self.assertEqual([line['text'] for line in lines], ['Bread Loaf    3.50', 'TOTAL'])

    def test_paragraph_breaks_on_block_change_and_large_gap(self):
        lines = [
            {'key': 'b1-p1-l1', 'text': 'A', 'box': [0, 0, 10, 20]},
            {'key': 'b1-p1-l2', 'text': 'B', 'box': [0, 25, 10, 45]},
            {'key': 'b1-p1-l3', 'text': 'C', 'box': [0, 120, 10, 140]},
            {'key': 'b2-p1-l1', 'text': 'D', 'box': [0, 145, 10, 165]},
        ]
        self.assertEqual(compose_text(lines), 'A\nB\n\nC\n\nD')

    def test_detects_two_text_columns_but_not_a_price_column(self):
        left = [_word('word', [10, 20 * i, 300, 20 * i + 15], f'b1-p1-l{i}') for i in range(20)]
        right = [_word('word', [400, 20 * i, 700, 20 * i + 15], f'b2-p1-l{i}') for i in range(20)]
        self.assertTrue(has_text_columns(left + right))
        prices = [_word('9.99', [650, 20 * i, 700, 20 * i + 15], f'b2-p1-l{i}') for i in range(20)]
        self.assertFalse(has_text_columns(left + prices))


class UnderstandingTests(SimpleTestCase):
    def _lines(self, *texts):
        return {'lines': [{'id': str(i), 'text': text, 'confidence': 0.95} for i, text in enumerate(texts)], 'tables': []}

    def test_receipt_fields(self):
        result = understand_document(self._lines(
            'CORNER BAKERY', 'Date: 05/01/2027', 'SUBTOTAL 5.75', 'TAX 8.0% 0.46',
            'TOTAL SAVINGS 1.00', 'TOTAL 6.21', 'VISA ****1234', 'THANK YOU',
        ))
        fields = {name: value['value'] for name, value in result['fields'].items()}
        self.assertEqual(result['document_type']['type'], 'receipt')
        self.assertEqual(fields['vendor'], 'CORNER BAKERY')
        self.assertEqual(fields['total'], 6.21)
        self.assertEqual(fields['tax'], 0.46)       # not the 8.0% rate
        self.assertEqual(fields['date'], '05/01/2027')

    def test_invoice_number_needs_a_digit(self):
        result = understand_document(self._lines('ACME LTD', 'INVOICE TOTAL 185.13', 'Invoice No: INV-2041'))
        self.assertEqual(result['document_type']['type'], 'invoice')
        self.assertEqual(result['fields']['invoice_number']['value'], 'INV-2041')

    def test_letters_get_no_money_fields(self):
        result = understand_document(self._lines('Dear Priya,', 'The total cost was 120.00 last year.', 'Yours sincerely,'))
        self.assertEqual(result['document_type']['type'], 'letter')
        self.assertNotIn('total', result['fields'])

    def test_flags_totals_that_do_not_add_up(self):
        result = understand_document(self._lines('CAFE', 'SUBTOTAL 20.25', 'TOTAL 30.51', 'CASH'))
        self.assertIn('totals_do_not_add_up', result['review_flags'])


class CleanupTests(SimpleTestCase):
    def test_fixes_ocr_artifacts_but_leaves_names_alone(self):
        text, changes = autocorrect_text('Total $ 12 . 50\nPaid 1O.5O by Meera\nrecieved docu-\nment')
        self.assertIn('$12.50', text)
        self.assertIn('10.50', text)
        self.assertIn('Meera', text)
        self.assertIn('document', text)
        self.assertTrue(changes)


class MetricTests(SimpleTestCase):
    def test_error_rates(self):
        self.assertEqual(error_rate('hello world', 'hello world'), 0)
        self.assertAlmostEqual(error_rate('abcd', 'abce'), 0.25)
        self.assertAlmostEqual(bag_of_words_f1('total 6.21 bread', 'bread total 6.21'), 1.0)


@unittest.skipUnless(TESSERACT, 'Tesseract is not installed')
class RecognitionTests(SimpleTestCase):
    def test_reads_a_photographed_receipt(self):
        result = recognise_page(load_image_bytes(photo_bytes()), ('en',))
        self.assertIn('CORNER BAKERY', result.text)
        self.assertIn('6.21', result.text)
        self.assertGreater(result.mean_confidence, 0.7)
        # one line of text per receipt row, not one word per line
        self.assertTrue(any('TOTAL' in line and '6.21' in line for line in result.text.split('\n')))

    def test_recovers_a_sideways_photo(self):
        image = cv2.rotate(load_image_bytes(png_bytes()), cv2.ROTATE_90_COUNTERCLOCKWISE)
        result = recognise_page(image, ('en',))
        self.assertIn('BAKERY', result.text)
        self.assertEqual(result.rotation, 90)
        self.assertIsInstance(result.image, np.ndarray)

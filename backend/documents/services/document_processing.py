"""Orchestrates OCR for one stored ``Document``.

Images go straight to the page pipeline. PDFs are handled page by page:
text-layer pages are read directly, scanned pages are rendered and OCR'd.
Progress is written to the database at every stage; those writes double as a
heartbeat so a crashed job can be detected (see ``tasks.recover_stale``).
"""

from __future__ import annotations

import logging
import os
import time

import cv2
from django.core.files.base import ContentFile

from .document_understanding import understand_document
from .image_processing import assess_quality, load_image_bytes
from .layout_analysis import analyse_layout
from .ocr_pipeline import DEFAULT_MAX_DIM, recognise_page
from .pdf_ingestion import open_pdf, read_page, render_page
from .script_detection import identify_scripts

logger = logging.getLogger(__name__)

MAX_PDF_PAGES = int(os.environ.get('OCR_MAX_PDF_PAGES', '10'))


class ProcessingCancelled(Exception):
    """The document was deleted or superseded while we were working on it."""


def read_file_bytes(field_file) -> bytes:
    try:
        field_file.open('rb')
        try:
            data = field_file.read()
        finally:
            field_file.close()
    except (FileNotFoundError, OSError, ValueError) as exc:
        raise FileNotFoundError('The original file is no longer in storage. Please upload it again.') from exc
    if not data:
        raise FileNotFoundError('The original file is empty or missing from storage.')
    return data


def _encode_png(image) -> bytes:
    ok, encoded = cv2.imencode('.png', image, [cv2.IMWRITE_PNG_COMPRESSION, 6])
    if not ok:
        raise ValueError('Could not encode the processed page image.')
    return encoded.tobytes()


def _page_words(result, page_number):
    return [{**word, 'page': page_number} for word in result.words]


def _page_record(number, source, *, width, height, lines, text, scale=None, **extra):
    return {
        'page': number,
        'source': source,                 # 'ocr' | 'text_layer' | 'skipped'
        'width': int(width),
        'height': int(height),
        'render_scale': scale,            # pixels per PDF point, for text overlays
        'char_count': sum(1 for ch in text if not ch.isspace()),
        'lines': lines,
        **extra,
    }


def _process_image(document, data, languages, report):
    report('detecting_page', 25)
    image = load_image_bytes(data)
    report('recognising_text', 45)
    result = recognise_page(image, languages)
    pages = [_page_record(
        1, 'ocr', width=result.image.shape[1], height=result.image.shape[0],
        lines=result.lines, text=result.text, strategy=result.strategy,
        seconds=result.seconds, mean_confidence=result.mean_confidence,
    )]
    meta = {
        'capture': result.capture,
        'quality': result.quality,
        'rotation': result.rotation,
        'strategy': result.strategy,
    }
    return {
        'text': result.text,
        'words': _page_words(result, 1),
        'pages': pages,
        'preview': result.image,
        'engine': result.engine,
        'strategy': result.strategy,
        'boundary_detected': result.capture.get('mode') == 'perspective_corrected',
        'meta': meta,
    }


def _process_pdf(document, data, languages, report):
    pdf = open_pdf(data)
    try:
        total = len(pdf)
        if total == 0:
            raise ValueError('The PDF has no pages.')
        limit = min(total, MAX_PDF_PAGES)
        texts, words, pages = [], [], []
        preview, engine, strategy = None, None, None
        ocr_pages = 0
        for index in range(limit):
            report(f'page_{index + 1}_of_{limit}', 20 + int(65 * index / limit))
            info = read_page(pdf, index)
            if info.has_text_layer:
                if preview is None:
                    preview, _ = render_page(pdf, index, DEFAULT_MAX_DIM)
                lines = [{'key': f't{index}-{n}', 'text': line, 'box': None, 'confidence': 1.0}
                         for n, line in enumerate(info.text.split('\n')) if line.strip()]
                pages.append(_page_record(info.number, 'text_layer', width=info.width_pt, height=info.height_pt,
                                          lines=lines, text=info.text, rotation=info.rotation))
                texts.append(info.text)
                continue
            image, scale = render_page(pdf, index, DEFAULT_MAX_DIM)
            result = recognise_page(image, languages, is_photo=False)
            ocr_pages += 1
            engine, strategy = engine or result.engine, strategy or result.strategy
            if preview is None:
                preview = result.image
            # Boxes refer to the rendered image. The renderer may have rescaled it
            # in ``prepare_for_ocr``; record the real pixels-per-point scale.
            effective_scale = scale * result.image.shape[1] / image.shape[1]
            pages.append(_page_record(
                info.number, 'ocr', width=result.image.shape[1], height=result.image.shape[0],
                lines=result.lines, text=result.text, scale=effective_scale, rotation=info.rotation,
                strategy=result.strategy, seconds=result.seconds, mean_confidence=result.mean_confidence,
            ))
            words.extend(_page_words(result, info.number))
            texts.append(result.text)
        for number in range(limit + 1, total + 1):
            pages.append(_page_record(number, 'skipped', width=0, height=0, lines=[], text=''))
    finally:
        pdf.close()

    text_pages = sum(1 for page in pages if page['source'] == 'text_layer')
    if ocr_pages and text_pages:
        engine_label = f'{engine} + pdf-text-layer'
    elif ocr_pages:
        engine_label = engine
    else:
        engine_label = 'pdf-text-layer'
    return {
        'text': '\n\n'.join(text for text in texts if text.strip()),
        'words': words,
        'pages': pages,
        'preview': preview,
        'engine': engine_label,
        'strategy': strategy or 'pdf_text_layer',
        'boundary_detected': False,
        'meta': {
            'pages_total': total,
            'pages_ocr': ocr_pages,
            'pages_text_layer': text_pages,
            'pages_skipped': max(0, total - limit),
            'quality': assess_quality(preview) if preview is not None else {},
        },
    }


def _understanding(text, pages, words):
    """Document type and key fields (vendor, date, total...) from the text."""
    lines = []
    for page in pages:
        for index, line in enumerate(page['lines']):
            lines.append({'id': f"p{page['page']}-{index}", 'text': line['text'], 'confidence': line['confidence']})
    tables = []
    first_page_words = [w for w in words if w.get('page') == 1]
    if first_page_words:
        detections = [{
            'text': w['text'], 'confidence': w['confidence'],
            'bounding_box': [[w['box'][0], w['box'][1]], [w['box'][2], w['box'][1]], [w['box'][2], w['box'][3]], [w['box'][0], w['box'][3]]],
        } for w in first_page_words]
        tables = analyse_layout(detections).get('tables', [])
    understanding = understand_document({'lines': lines, 'tables': tables})
    understanding['scripts'] = identify_scripts(text)
    return understanding


def process_document(document, languages=None, on_progress=None):
    """Run OCR for ``document`` and persist the results on it.

    ``on_progress(stage, percent)`` is called at each stage; it should save the
    progress and raise ``ProcessingCancelled`` if the job is no longer wanted.
    """
    started = time.perf_counter()
    report = on_progress or (lambda stage, percent: None)
    if not document.uploaded_file:
        raise ValueError('Document has no uploaded file.')

    languages = tuple(languages or [code for code in document.ocr_languages.split(',') if code] or ['en'])
    report('reading_file', 10)
    data = read_file_bytes(document.uploaded_file)
    is_pdf = data[:5] == b'%PDF-'
    output = (_process_pdf if is_pdf else _process_image)(document, data, languages, report)

    report('understanding_document', 90)
    understanding = _understanding(output['text'], output['pages'], output['words'])
    confidences = [w['confidence'] for w in output['words']]

    if output['preview'] is not None:
        document.processed_file.save(f'{document.pk}_page1.png', ContentFile(_encode_png(output['preview'])), save=False)

    document.extracted_text = output['text']
    document.corrected_text = None
    document.ocr_results = output['words']
    document.pages_data = output['pages']
    document.page_count = len(output['pages'])
    document.is_multipage = document.page_count > 1
    document.average_confidence = round(sum(confidences) / len(confidences), 4) if confidences else None
    document.ocr_engine = output['engine']
    document.processing_strategy = output['strategy']
    document.boundary_detected = output['boundary_detected']
    document.quality_metrics = {
        **output['meta'],
        'languages': list(languages),
        'word_count': len(output['text'].split()),
        'low_confidence_words': sum(1 for value in confidences if value < 0.6),
    }
    document.document_type = understanding['document_type']['type']
    document.document_data = understanding
    document.processing_duration = round(time.perf_counter() - started, 3)
    return document

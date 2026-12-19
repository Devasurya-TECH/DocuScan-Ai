"""Exports: TXT, Word (.docx) and PDF, always built from the user's latest text.

* ``txt``              the corrected text, UTF-8.
* ``docx``             one Word paragraph per line; wide gaps become right-aligned
                       tab stops, so receipt prices line up in Word.
* ``pdf`` (clean)      the corrected text typeset on A4.
* ``pdf`` (searchable) the page image with an invisible text layer on top, like
                       a scanner app produces: it looks like the scan, but text can
                       be searched, selected and copied. For PDF uploads the
                       original pages are kept and only scanned pages get a layer.

Files are generated in memory and streamed back; nothing is written to
storage, so exports never go stale or fill the disk.
"""

from __future__ import annotations

import io
import re
from functools import lru_cache
from pathlib import Path

from docx import Document as WordDocument
from docx.enum.text import WD_TAB_ALIGNMENT
from docx.shared import Pt
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

from .document_processing import read_file_bytes

GAP = re.compile(r' {3,}')
FONT_CANDIDATES = {
    'sans': ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'],
    'mono': ['/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'],
}


class ExportError(ValueError):
    pass


@lru_cache(maxsize=None)
def _font(kind: str) -> str:
    """Register a Unicode TTF if available; fall back to a built-in font."""
    for path in FONT_CANDIDATES[kind]:
        if Path(path).exists():
            name = f'DocuScan-{kind}'
            pdfmetrics.registerFont(TTFont(name, path))
            return name
    return 'Courier' if kind == 'mono' else 'Helvetica'


def export_document(document, export_format: str, mode: str = 'clean') -> tuple[bytes, str, str]:
    """Return ``(content, filename, content_type)``."""
    if document.status != 'completed':
        raise ExportError('Text is still being extracted. Try again when processing is complete.')
    stem = re.sub(r'[^\w\- ]+', '', document.title or f'document-{document.pk}').strip() or f'document-{document.pk}'
    text = document.effective_text
    if export_format == 'txt':
        return text.encode('utf-8'), f'{stem}.txt', 'text/plain; charset=utf-8'
    if export_format == 'docx':
        return build_docx(text), f'{stem}.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    if export_format == 'pdf' and mode == 'searchable':
        return build_searchable_pdf(document), f'{stem} (searchable).pdf', 'application/pdf'
    if export_format == 'pdf':
        return build_clean_pdf(text, stem), f'{stem}.pdf', 'application/pdf'
    raise ExportError(f'Unsupported export format: {export_format}')


# ---------------------------------------------------------------------------
# Word
# ---------------------------------------------------------------------------

def build_docx(text: str) -> bytes:
    word = WordDocument()
    normal = word.styles['Normal']
    normal.font.name = 'Calibri'
    normal.font.size = Pt(11)
    normal.paragraph_format.space_after = Pt(0)
    section = word.sections[0]
    usable_width = section.page_width - section.left_margin - section.right_margin

    blocks = [block for block in re.split(r'\n\s*\n', text.strip()) if block.strip()] if text.strip() else []
    if not blocks:
        word.add_paragraph('(No text was extracted from this document.)')
    for block_index, block in enumerate(blocks):
        for line_index, line in enumerate(block.split('\n')):
            paragraph = word.add_paragraph()
            parts = GAP.split(line.rstrip())
            if len(parts) > 1:
                # "Item name      12.99" -> name, tab, right-aligned amount.
                paragraph.paragraph_format.tab_stops.add_tab_stop(usable_width, WD_TAB_ALIGNMENT.RIGHT)
                paragraph.add_run('    '.join(parts[:-1]) + '\t' + parts[-1])
            else:
                paragraph.add_run(line.strip())
            if block_index == 0 and line_index == 0 and len(line) <= 60:
                paragraph.runs[0].bold = True
                paragraph.runs[0].font.size = Pt(14)
        word.paragraphs[-1].paragraph_format.space_after = Pt(10)
    buffer = io.BytesIO()
    word.save(buffer)
    return buffer.getvalue()


# ---------------------------------------------------------------------------
# Clean PDF
# ---------------------------------------------------------------------------

def _escape(value: str) -> str:
    return value.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def build_clean_pdf(text: str, title: str) -> bytes:
    buffer = io.BytesIO()
    pdf = SimpleDocTemplate(buffer, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm,
                            topMargin=20 * mm, bottomMargin=20 * mm, title=title, author='DocuScan AI')
    tabular = bool(GAP.search(text))  # receipts: monospace keeps columns aligned
    body = ParagraphStyle('body', fontName=_font('mono' if tabular else 'sans'), fontSize=9.5 if tabular else 11,
                          leading=13 if tabular else 15)
    story = []
    for block in re.split(r'\n\s*\n', text.strip()) if text.strip() else []:
        for line in block.split('\n'):
            content = _escape(line.rstrip()).replace('  ', '&nbsp; ') if tabular else _escape(line.strip())
            story.append(Paragraph(content or '&nbsp;', body))
        story.append(Spacer(1, 8))
    if not story:
        story.append(Paragraph('(No text was extracted from this document.)', body))
    pdf.build(story)
    return buffer.getvalue()


# ---------------------------------------------------------------------------
# Searchable PDF
# ---------------------------------------------------------------------------

def _line_texts(document) -> list[list[str]]:
    """Text for every stored line, per page, using the user's corrections when
    they line up one-to-one with the OCR lines (the usual case: fixing words)."""
    pages = document.pages_data or []
    original = [[line['text'] for line in page.get('lines', [])] for page in pages]
    if document.corrected_text is None:
        return original
    corrected = [line for line in document.corrected_text.split('\n') if line.strip()]
    if len(corrected) != sum(len(lines) for lines in original):
        return original  # lines were added or removed; keep OCR text aligned with the image
    out, position = [], 0
    for lines in original:
        out.append(corrected[position:position + len(lines)])
        position += len(lines)
    return out


def _draw_invisible_lines(pdf, lines, texts, px_to_pt, page_height_pt):
    font = _font('sans')
    for line, text in zip(lines, texts):
        box = line.get('box')
        text = GAP.sub('  ', text.strip())
        if not box or not text:
            continue
        x0, y0, x1, y1 = (value * px_to_pt for value in box)
        size = max(4.0, (y1 - y0) * 0.85)
        natural = pdfmetrics.stringWidth(text, font, size) or 1.0
        obj = pdf.beginText(x0, page_height_pt - y1 + (y1 - y0) * 0.15)
        obj.setTextRenderMode(3)  # invisible: selectable and searchable, not painted
        obj.setFont(font, size)
        obj.setHorizScale(max(10.0, min(400.0, 100.0 * (x1 - x0) / natural)))
        obj.textLine(text)
        pdf.drawText(obj)


def build_searchable_pdf(document) -> bytes:
    if document.file_type == 'pdf':
        return _overlay_original_pdf(document)
    if not document.processed_file:
        raise ExportError('The page image is not available for this document. Reprocess it first.')
    from reportlab.lib.utils import ImageReader
    image = ImageReader(io.BytesIO(read_file_bytes(document.processed_file)))
    width_px, height_px = image.getSize()
    px_to_pt = min(A4[0] / width_px, A4[1] / height_px)
    width_pt, height_pt = width_px * px_to_pt, height_px * px_to_pt

    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=(width_pt, height_pt))
    pdf.setTitle(document.title or 'Document')
    pdf.drawImage(image, 0, 0, width=width_pt, height=height_pt)
    page = (document.pages_data or [{}])[0]
    _draw_invisible_lines(pdf, page.get('lines', []), _line_texts(document)[0] if document.pages_data else [], px_to_pt, height_pt)
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def _overlay_original_pdf(document) -> bytes:
    """Keep the uploaded PDF's pages and add invisible text to OCR'd pages."""
    from pypdf import PdfReader, PdfWriter

    original = read_file_bytes(document.uploaded_file)
    pages = document.pages_data or []
    if not any(page.get('source') == 'ocr' for page in pages):
        return original  # digital PDF: already searchable
    reader = PdfReader(io.BytesIO(original))
    writer = PdfWriter(clone_from=reader)
    texts = _line_texts(document)
    for page, page_texts in zip(pages, texts):
        if page.get('source') != 'ocr' or page.get('rotation') or not page.get('render_scale'):
            continue
        target = writer.pages[page['page'] - 1]
        box = target.mediabox
        width_pt, height_pt = float(box.width), float(box.height)
        layer = io.BytesIO()
        pdf = canvas.Canvas(layer, pagesize=(width_pt, height_pt))
        _draw_invisible_lines(pdf, page['lines'], page_texts, 1.0 / page['render_scale'], height_pt)
        pdf.showPage()
        pdf.save()
        overlay = PdfReader(io.BytesIO(layer.getvalue())).pages[0]
        if float(box.left) or float(box.bottom):
            from pypdf import Transformation
            overlay.add_transformation(Transformation().translate(float(box.left), float(box.bottom)))
        target.merge_page(overlay)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()

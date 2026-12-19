"""PDF pages: use the embedded text layer when there is one, render otherwise.

Digital PDFs (exported from Word, invoices from billing systems) already
contain text, so OCR would only add errors. Scanned PDFs are just images
inside a PDF wrapper; those pages are rendered with PDFium and sent through
the same OCR pipeline as photos.
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

MIN_TEXT_LAYER_CHARS = 25  # fewer real characters than this => treat as scanned


@dataclass
class PdfPage:
    number: int                 # 1-based
    width_pt: float
    height_pt: float
    rotation: int
    text: str                   # embedded text ('' for scanned pages)

    @property
    def has_text_layer(self):
        return sum(1 for ch in self.text if not ch.isspace()) >= MIN_TEXT_LAYER_CHARS


def open_pdf(data: bytes):
    import pypdfium2 as pdfium
    try:
        return pdfium.PdfDocument(data)
    except pdfium.PdfiumError as exc:
        message = str(exc).lower()
        if 'password' in message:
            raise ValueError('This PDF is password-protected. Remove the password and upload it again.') from exc
        raise ValueError('The PDF could not be opened; it may be damaged.') from exc


def read_page(pdf, index: int) -> PdfPage:
    page = pdf[index]
    try:
        width, height = page.get_size()
        textpage = page.get_textpage()
        try:
            text = textpage.get_text_bounded() or ''
        finally:
            textpage.close()
        return PdfPage(index + 1, float(width), float(height), int(page.get_rotation() or 0), _tidy(text))
    finally:
        page.close()


def render_page(pdf, index: int, max_dim: int) -> tuple[np.ndarray, float]:
    """Render a page to BGR pixels; returns (image, pixels-per-point scale)."""
    page = pdf[index]
    try:
        width, height = page.get_size()
        scale = max_dim / max(width, height)
        pil = page.render(scale=scale).to_pil().convert('RGB')
        return cv2.cvtColor(np.asarray(pil), cv2.COLOR_RGB2BGR), scale
    finally:
        page.close()


def _tidy(text: str) -> str:
    lines = [line.rstrip() for line in text.replace('\r\n', '\n').replace('\r', '\n').split('\n')]
    out, blank = [], False
    for line in lines:
        if line.strip():
            out.append(line)
            blank = False
        elif not blank and out:
            out.append('')
            blank = True
    return '\n'.join(out).strip()

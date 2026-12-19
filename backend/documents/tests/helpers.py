"""Synthetic test documents, generated in memory so tests need no fixtures."""

import io
import shutil

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

TESSERACT = shutil.which('tesseract') is not None

RECEIPT_LINES = [
    'CORNER BAKERY',
    '12 Market Street',
    'Date: 05/01/2027',
    'Bread Loaf          3.50',
    'Butter              2.25',
    'SUBTOTAL            5.75',
    'TAX                 0.46',
    'TOTAL               6.21',
    'THANK YOU',
]


def _font(size):
    for path in ('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
                 '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf'):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def page_image(lines=RECEIPT_LINES, size=(900, 1100), font_size=34):
    page = Image.new('RGB', size, 'white')
    draw = ImageDraw.Draw(page)
    y = 60
    for line in lines:
        draw.text((60, y), line, font=_font(font_size), fill='black')
        y += int(font_size * 1.6)
    return page


def photo_bytes(lines=RECEIPT_LINES):
    """A page photographed on a dark table, slightly rotated."""
    page = cv2.cvtColor(np.array(page_image(lines)), cv2.COLOR_RGB2BGR)
    canvas = np.full((1500, 1300, 3), (40, 45, 50), np.uint8)
    h, w = page.shape[:2]
    source = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    target = np.float32([[180, 150], [1100, 190], [1080, 1350], [160, 1310]])
    matrix = cv2.getPerspectiveTransform(source, target)
    warped = cv2.warpPerspective(page, matrix, (1300, 1500))
    mask = cv2.warpPerspective(np.full((h, w), 255, np.uint8), matrix, (1300, 1500))
    canvas[mask > 0] = warped[mask > 0]
    ok, encoded = cv2.imencode('.jpg', canvas, [cv2.IMWRITE_JPEG_QUALITY, 92])
    assert ok
    return encoded.tobytes()


def png_bytes(lines=RECEIPT_LINES):
    buffer = io.BytesIO()
    page_image(lines).save(buffer, format='PNG')
    return buffer.getvalue()


def digital_pdf_bytes(lines=('Quarterly Report', 'Revenue grew by twelve percent this quarter.', 'Prepared by the finance team.')):
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    y = 780
    for line in lines:
        pdf.drawString(72, y, line)
        y -= 24
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def scanned_pdf_bytes(lines=RECEIPT_LINES):
    """A PDF that contains only an image of text (no text layer)."""
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfgen import canvas
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    pdf.drawImage(ImageReader(page_image(lines)), 40, 120, width=515, height=630)
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()

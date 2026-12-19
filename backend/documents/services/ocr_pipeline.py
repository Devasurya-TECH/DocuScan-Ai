"""Turn one page image into words, lines and readable text.

The interesting decision is which Tesseract page-segmentation mode to trust:

* ``psm 3`` (automatic layout) reads multi-column articles in the right order,
  but on receipts it often splits the right-aligned prices into a separate
  block and drops or garbles them.
* ``psm 6`` (one uniform block) keeps every receipt row together, but reads
  straight across the gutter of a two-column page.

So we run psm 3 first. If it found real side-by-side text columns we keep it;
otherwise we also run psm 6 and keep it unless it recovered clearly less text.
On the labelled benchmark this choice cut mean CER from 0.29 to under 0.05
(see ``python manage.py evaluate_ocr``).
"""

from __future__ import annotations

import os
import time
from collections import OrderedDict, defaultdict
from dataclasses import dataclass, field
from statistics import median

import cv2
import numpy as np

from .image_processing import assess_quality, page_capture, prepare_for_ocr, resize_max
from .ocr import get_engine

DEFAULT_MAX_DIM = int(os.environ.get('OCR_MAX_DIM', '1600'))
LOW_CONFIDENCE = 0.55
BLOCK_PSM = int(os.environ.get('OCR_BLOCK_PSM', '6'))


@dataclass
class PageResult:
    words: list
    lines: list
    text: str
    image: np.ndarray            # the prepared (enhanced) image the boxes refer to
    engine: str
    strategy: str
    seconds: float
    rotation: int = 0
    capture: dict = field(default_factory=dict)
    quality: dict = field(default_factory=dict)

    @property
    def mean_confidence(self):
        return round(sum(w['confidence'] for w in self.words) / len(self.words), 4) if self.words else None


# ---------------------------------------------------------------------------
# Lines and text
# ---------------------------------------------------------------------------

def group_lines(words: list[dict]) -> list[dict]:
    """Group words that share an engine line key, keeping engine reading order."""
    grouped: OrderedDict[str, list[int]] = OrderedDict()
    for index, item in enumerate(words):
        grouped.setdefault(item['line'], []).append(index)

    lines = []
    for key, indexes in grouped.items():
        members = sorted(indexes, key=lambda i: words[i]['box'][0])
        heights = [words[i]['box'][3] - words[i]['box'][1] for i in members]
        gap_limit = max(heights) * 2.5 if heights else 0
        parts = []
        for position, word_index in enumerate(members):
            if position:
                previous = words[members[position - 1]]['box']
                gap = words[word_index]['box'][0] - previous[2]
                # A wide gap means separate columns on the same row (an item and its
                # price). Keep it visible so the text stays aligned in a monospace editor.
                parts.append('    ' if gap > gap_limit else ' ')
            parts.append(words[word_index]['text'])
        boxes = [words[i]['box'] for i in members]
        lines.append({
            'key': key,
            'text': ''.join(parts),
            'box': [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)],
            'confidence': round(sum(words[i]['confidence'] for i in members) / len(members), 4),
        })
    return lines


def compose_text(lines: list[dict]) -> str:
    """Join lines, inserting a blank line between paragraphs.

    A paragraph break is either an engine paragraph change or a vertical gap
    much larger than a normal line spacing (receipt sections).
    """
    if not lines:
        return ''
    heights = [line['box'][3] - line['box'][1] for line in lines]
    typical = median(heights) if heights else 0
    out = []
    for index, line in enumerate(lines):
        if index:
            previous = lines[index - 1]
            new_paragraph = previous['key'].rsplit('-', 1)[0] != line['key'].rsplit('-', 1)[0]
            gap = line['box'][1] - previous['box'][3]
            if new_paragraph or (typical and gap > typical * 1.6):
                out.append('')
        out.append(line['text'])
    return '\n'.join(out)


# ---------------------------------------------------------------------------
# Strategy selection
# ---------------------------------------------------------------------------

def text_score(words: list[dict]) -> float:
    """Confidence-weighted amount of readable text; penalises junk fragments."""
    useful = sum(len(w['text']) * w['confidence'] for w in words if w['confidence'] >= 0.3)
    junk = sum(1 for w in words if w['confidence'] < 0.3)
    return useful - 0.5 * junk


def has_text_columns(words: list[dict]) -> bool:
    """True when psm 3 found two wide, side-by-side blocks of running text."""
    if len(words) < 30:
        return False
    blocks = defaultdict(list)
    for item in words:
        blocks[item['line'].split('-', 1)[0]].append(item['box'])
    left = min(w['box'][0] for w in words)
    right = max(w['box'][2] for w in words)
    text_width = max(right - left, 1)
    wide = []
    for boxes in blocks.values():
        if len(boxes) < 12:
            continue
        box = [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)]
        if box[2] - box[0] >= 0.25 * text_width:
            wide.append(box)
    for i, a in enumerate(wide):
        for b in wide[i + 1:]:
            disjoint = a[2] <= b[0] or b[2] <= a[0]
            overlap = min(a[3], b[3]) - max(a[1], b[1])
            if disjoint and overlap >= 0.5 * min(a[3] - a[1], b[3] - b[1]):
                return True
    return False


def _recognise(engine, image) -> tuple[list[dict], str]:
    if engine.name != 'tesseract':
        return engine.extract(image), 'model_layout'
    automatic = engine.extract(image, psm=3)
    if has_text_columns(automatic):
        return automatic, 'psm3_columns'
    block = engine.extract(image, psm=BLOCK_PSM)
    if text_score(block) >= 0.85 * text_score(automatic):
        return block, f'psm{BLOCK_PSM}_block'
    return automatic, 'psm3_auto'


_ROTATE = {90: cv2.ROTATE_90_CLOCKWISE, 180: cv2.ROTATE_180, 270: cv2.ROTATE_90_COUNTERCLOCKWISE}


def recognise_page(image: np.ndarray, languages=('en',), *, is_photo=True, max_dim=None) -> PageResult:
    """Full single-page pipeline: capture -> enhance -> OCR -> lines -> text."""
    started = time.perf_counter()
    max_dim = max_dim or DEFAULT_MAX_DIM
    capture = {'mode': 'pdf_render'}
    # Cap huge inputs (50 MP photos) to protect a 512 MB instance. Warping at
    # full resolution and *then* downscaling keeps strokes sharper than
    # warping a small copy (benchmark: CER 0.006 vs 0.023 on the clean receipt).
    image = resize_max(image, 4000)
    if is_photo:
        image, capture = page_capture(image)
    prepared = prepare_for_ocr(image, max_dim)
    engine = get_engine(languages)
    words, strategy = _recognise(engine, prepared)

    rotation = 0
    weak = not words or (sum(w['confidence'] for w in words) / len(words)) < LOW_CONFIDENCE
    if weak and engine.name == 'tesseract':
        rotation = engine.detect_rotation(prepared)
        if rotation in _ROTATE:
            rotated = cv2.rotate(prepared, _ROTATE[rotation])
            rotated_words, rotated_strategy = _recognise(engine, rotated)
            if text_score(rotated_words) > text_score(words):
                prepared, words, strategy = rotated, rotated_words, rotated_strategy
            else:
                rotation = 0
        else:
            rotation = 0

    lines = group_lines(words)
    return PageResult(
        words=words,
        lines=lines,
        text=compose_text(lines),
        image=prepared,
        engine=engine.identifier,
        strategy=strategy,
        seconds=round(time.perf_counter() - started, 3),
        rotation=rotation,
        capture=capture,
        quality=assess_quality(image),
    )

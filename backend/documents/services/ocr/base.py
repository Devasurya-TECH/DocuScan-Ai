"""Common contract every OCR engine adapter follows.

An engine receives a prepared image (uint8, grayscale or BGR) and returns a
list of *word* detections in this shape::

    {
        'text': 'TOTAL',
        'confidence': 0.96,              # 0..1
        'box': [x0, y0, x1, y1],         # pixels in the input image
        'line': 'b1-p1-l3',              # words sharing a key form one text line
    }

Keeping the shape small matters: detections are stored as JSON per document.
"""

from abc import ABC, abstractmethod


class OCRUnavailable(RuntimeError):
    """Raised when an engine cannot run in this environment."""


class OCREngine(ABC):
    name = ''
    model_name = ''

    def __init__(self, languages=('en',)):
        self.languages = tuple(languages) or ('en',)

    @property
    def identifier(self):
        return f'{self.name}:{self.model_name}'

    @abstractmethod
    def is_available(self) -> bool:
        """Cheap check; must not load model weights."""

    @abstractmethod
    def extract(self, image, **options) -> list[dict]:
        """Return word detections for ``image``."""


def word(text, confidence, box, line):
    return {
        'text': str(text),
        'confidence': round(max(0.0, min(1.0, float(confidence))), 4),
        'box': [int(value) for value in box],
        'line': line,
    }

"""OCR engine registry.

Engines are looked up by name so a heavier model can be swapped in with one
environment variable, without touching the pipeline.
"""

import os

from .base import OCRUnavailable
from .doctr_engine import DocTREngine
from .tesseract_engine import TesseractEngine

ENGINES = {
    TesseractEngine.name: TesseractEngine,
    DocTREngine.name: DocTREngine,
}


def configured_engine_name():
    return os.environ.get('OCR_ENGINE', os.environ.get('OCR_DEFAULT_ENGINE', 'tesseract')).lower()


def get_engine(languages=('en',), name=None):
    """Return the configured engine, falling back to Tesseract if unavailable."""
    requested = (name or configured_engine_name()).lower()
    engine_type = ENGINES.get(requested)
    if engine_type is None:
        raise ValueError(f'Unknown OCR engine: {requested}')
    engine = engine_type(languages=languages)
    if engine.is_available():
        return engine
    fallback = TesseractEngine(languages=languages)
    if requested != fallback.name and fallback.is_available():
        return fallback
    raise OCRUnavailable(f'OCR engine "{requested}" is not available on this server.')


__all__ = ['ENGINES', 'OCRUnavailable', 'get_engine', 'configured_engine_name']

"""Tesseract 5 (LSTM) adapter.

Tesseract needs ~40 MB of RAM and no GPU, which is why it is the production
engine on a 512 MB free-tier instance.
"""

import logging
import os
import shutil
from functools import lru_cache
from importlib.util import find_spec

from .base import OCREngine, OCRUnavailable, word

logger = logging.getLogger(__name__)

# ISO 639-1 codes used by the API -> Tesseract traineddata names
LANGUAGE_CODES = {
    'en': 'eng', 'hi': 'hin', 'ml': 'mal', 'ta': 'tam', 'te': 'tel', 'kn': 'kan',
    'bn': 'ben', 'mr': 'mar', 'gu': 'guj', 'pa': 'pan', 'ur': 'urd', 'ar': 'ara',
    'es': 'spa', 'fr': 'fra', 'de': 'deu',
}
LANGUAGE_LABELS = {
    'en': 'English', 'hi': 'Hindi', 'ml': 'Malayalam', 'ta': 'Tamil', 'te': 'Telugu',
    'kn': 'Kannada', 'bn': 'Bengali', 'mr': 'Marathi', 'gu': 'Gujarati', 'pa': 'Punjabi',
    'ur': 'Urdu', 'ar': 'Arabic', 'es': 'Spanish', 'fr': 'French', 'de': 'German',
}


def _configure():
    import pytesseract
    command = os.environ.get('TESSERACT_CMD')
    if command:
        pytesseract.pytesseract.tesseract_cmd = command
    return pytesseract


@lru_cache(maxsize=1)
def installed_languages() -> tuple[str, ...]:
    """API language codes whose traineddata is installed on this server."""
    try:
        installed = set(_configure().get_languages(config=''))
    except Exception:  # binary missing or broken install
        return ()
    return tuple(code for code, name in LANGUAGE_CODES.items() if name in installed)


class TesseractEngine(OCREngine):
    name = 'tesseract'
    model_name = 'tesseract-5-lstm'

    def is_available(self):
        if find_spec('pytesseract') is None:
            return False
        command = os.environ.get('TESSERACT_CMD')
        return bool(command and os.path.exists(command)) or shutil.which('tesseract') is not None

    def _lang_string(self):
        names = []
        for code in self.languages:
            name = LANGUAGE_CODES.get(code.strip().lower())
            if name and name not in names:
                names.append(name)
        return '+'.join(names) or 'eng'

    def extract(self, image, psm=3, **_):
        """Run Tesseract and return word detections.

        ``psm`` is the page segmentation mode: 3 = automatic layout analysis
        (handles columns), 6 = treat the page as one uniform block (better for
        receipts, where 3 often drops the right-aligned price column).
        """
        if not self.is_available():
            raise OCRUnavailable('Tesseract is not installed on this server.')
        pytesseract = _configure()
        config = f'--oem 1 --psm {int(psm)}'
        language = self._lang_string()
        try:
            data = pytesseract.image_to_data(image, lang=language, config=config, output_type=pytesseract.Output.DICT)
        except pytesseract.TesseractError as exc:
            if language == 'eng':
                raise OCRUnavailable(f'Tesseract failed: {exc}') from exc
            logger.warning('Tesseract failed for %s (%s); retrying with English only.', language, exc)
            data = pytesseract.image_to_data(image, lang='eng', config=config, output_type=pytesseract.Output.DICT)

        words = []
        for index, raw in enumerate(data['text']):
            text = str(raw).strip()
            try:
                confidence = float(data['conf'][index])
            except (TypeError, ValueError):
                confidence = -1.0
            width, height = int(data['width'][index]), int(data['height'][index])
            if not text or confidence < 0 or width <= 0 or height <= 0:
                continue
            left, top = int(data['left'][index]), int(data['top'][index])
            line = f"b{data['block_num'][index]}-p{data['par_num'][index]}-l{data['line_num'][index]}"
            words.append(word(text, confidence / 100.0, [left, top, left + width, top + height], line))
        return words

    def detect_rotation(self, image):
        """Return clockwise degrees (0/90/180/270) the page should be rotated, or 0."""
        pytesseract = _configure()
        try:
            osd = pytesseract.image_to_osd(image, config='--psm 0', output_type=pytesseract.Output.DICT)
        except Exception:  # OSD data missing or too little text
            return 0
        if float(osd.get('orientation_conf', 0)) < 2.0:
            return 0
        return int(osd.get('rotate', 0)) % 360

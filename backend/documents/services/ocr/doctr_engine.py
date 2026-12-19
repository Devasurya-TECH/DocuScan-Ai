"""Optional docTR adapter (deep-learning OCR, PyTorch).

docTR pairs a DBNet text detector with a CRNN recogniser. It is more accurate
than Tesseract on difficult photos but needs ~1 GB of RAM, so it is opt-in:
``pip install "python-doctr[torch]"`` and set ``OCR_ENGINE=doctr``.
"""

import threading
from importlib.util import find_spec

import cv2

from .base import OCREngine, OCRUnavailable, word


class DocTREngine(OCREngine):
    name = 'doctr'
    model_name = 'db_mobilenet_v3_large+crnn_mobilenet_v3_large'
    _predictor = None
    _lock = threading.Lock()

    def is_available(self):
        return find_spec('doctr') is not None and find_spec('torch') is not None

    @classmethod
    def _load(cls):
        if cls._predictor is None:
            with cls._lock:
                if cls._predictor is None:
                    try:
                        import torch
                        from doctr.models import ocr_predictor
                        torch.set_num_threads(2)
                        cls._predictor = ocr_predictor(
                            det_arch='db_mobilenet_v3_large',
                            reco_arch='crnn_mobilenet_v3_large',
                            pretrained=True,
                        )
                    except Exception as exc:
                        raise OCRUnavailable(f'Could not load docTR: {exc}') from exc
        return cls._predictor

    def extract(self, image, **_):
        if not self.is_available():
            raise OCRUnavailable('python-doctr is not installed.')
        import torch
        predictor = self._load()
        rgb = cv2.cvtColor(image, cv2.COLOR_GRAY2RGB if image.ndim == 2 else cv2.COLOR_BGR2RGB)
        height, width = rgb.shape[:2]
        with torch.inference_mode():
            page = predictor([rgb]).export()['pages'][0]
        words = []
        for block_index, block in enumerate(page.get('blocks', [])):
            for line_index, line in enumerate(block.get('lines', [])):
                for item in line.get('words', []):
                    (x0, y0), (x1, y1) = item['geometry']
                    words.append(word(
                        item['value'], item.get('confidence', 0.0),
                        [x0 * width, y0 * height, x1 * width, y1 * height],
                        f'b{block_index}-l{line_index}',
                    ))
        return words

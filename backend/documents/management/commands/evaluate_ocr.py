"""Benchmark the OCR pipeline on the labelled dataset.

    python manage.py evaluate_ocr                 # current pipeline
    python manage.py evaluate_ocr --max-dim 1280  # try another resolution
    python manage.py evaluate_ocr --json results.json

Each image in evaluation/dataset/<category>/images has a hand-checked
transcription in ../ground_truth/<name>.txt.
"""

import json
import time
from pathlib import Path
from statistics import mean

from django.core.management.base import BaseCommand

from documents.services.image_processing import load_image_bytes
from documents.services.ocr_evaluation import evaluate
from documents.services.ocr_pipeline import recognise_page

DATASET = Path(__file__).resolve().parents[2] / 'evaluation' / 'dataset'
IMAGE_SUFFIXES = {'.png', '.jpg', '.jpeg'}


class Command(BaseCommand):
    help = 'Measure CER / WER / bag-of-words F1 and latency on the labelled OCR dataset.'

    def add_arguments(self, parser):
        parser.add_argument('--max-dim', type=int, default=None, help='Longest side used for OCR (default: OCR_MAX_DIM).')
        parser.add_argument('--languages', default='en')
        parser.add_argument('--json', dest='json_path', help='Also write per-sample results to this file.')

    def handle(self, *args, **options):
        rows = []
        for image_path in sorted(DATASET.glob('*/images/*')):
            if image_path.suffix.lower() not in IMAGE_SUFFIXES:
                continue
            truth = image_path.parent.parent / 'ground_truth' / f'{image_path.stem}.txt'
            if not truth.exists():
                continue
            image = load_image_bytes(image_path.read_bytes())
            started = time.perf_counter()
            result = recognise_page(image, tuple(options['languages'].split(',')), max_dim=options['max_dim'])
            seconds = time.perf_counter() - started
            rows.append({
                'sample': image_path.stem,
                'category': image_path.parent.parent.name,
                'strategy': result.strategy,
                'seconds': round(seconds, 3),
                **{k: round(v, 4) for k, v in evaluate(truth.read_text(encoding='utf-8'), result.text).items()},
            })

        if not rows:
            self.stderr.write('No labelled samples found.')
            return
        self.stdout.write(f"{'sample':24} {'CER':>6} {'WER':>6} {'F1':>6} {'sec':>6}  strategy")
        for row in rows:
            self.stdout.write(f"{row['sample']:24} {row['cer']:6.3f} {row['wer']:6.3f} {row['f1']:6.3f} {row['seconds']:6.2f}  {row['strategy']}")
        summary = {key: round(mean(row[key] for row in rows), 4) for key in ('cer', 'wer', 'f1', 'seconds')}
        self.stdout.write(self.style.SUCCESS(
            f"{'MEAN':24} {summary['cer']:6.3f} {summary['wer']:6.3f} {summary['f1']:6.3f} {summary['seconds']:6.2f}  ({len(rows)} samples)"
        ))
        if options['json_path']:
            Path(options['json_path']).write_text(json.dumps({'summary': summary, 'samples': rows}, indent=2))

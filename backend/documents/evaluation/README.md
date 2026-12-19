# OCR evaluation set

Images with hand-checked transcriptions, used to measure every change to the pipeline.

```
dataset/<category>/images/<name>.jpg|png
dataset/<category>/ground_truth/<name>.txt
```

Run from `backend/`:

```bash
python manage.py evaluate_ocr                 # current settings
python manage.py evaluate_ocr --max-dim 1280  # compare a setting
python manage.py evaluate_ocr --json out.json # keep per-sample results
```

## Metrics

- **CER**: character edit distance divided by the reference length, after collapsing whitespace and lower-casing. Sensitive to reading order.
- **WER**: the same at word level.
- **F1**: bag-of-words F1 on alphanumeric tokens. Ignores order, which matters for receipts where the order of "item" and "price" columns is ambiguous.

OCR confidence is never used as an accuracy measure; it is the model's opinion of itself.

## Current samples

| Category | Samples | Source |
| --- | --- | --- |
| `invoices_bills` | 6 receipts and invoices: clean, tilted, low light, wrinkled, long, shot at an angle | Phone-style photos |
| `printed_pages` | Typed letter, two-column article, dense A4 page | Rendered with Pillow, then warped, shaded and noised to look like photos |

Ground truth follows the visible text line by line in natural reading order. If an image and its text disagree, fix
the text by looking at the image, never by copying OCR output.

## Known weakness of this set

All nine images were used while tuning the pipeline, so results are optimistic. Before changing a default, add new
images that were not used for tuning (a held-out split) and compare on those.

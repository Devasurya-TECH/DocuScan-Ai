# DocuScan AI

Turn photos and scans of paper documents into editable text, Word files and searchable PDFs.
DocuScan finds the page in a phone photo, flattens it, removes shadows, reads it with OCR, and
**highlights the words it is unsure about**, so a person knows exactly what to check before exporting.

![Landing page with a real OCR result: low-confidence words are highlighted](docs/screenshots/landing.png)

| Review and edit (dark theme) | On a phone |
| --- | --- |
| ![Workspace with OCR boxes, editable text and exports](docs/screenshots/workspace.png) | ![Mobile workspace](docs/screenshots/mobile.png) |

## What it does

- **Upload** a JPG, PNG or PDF (up to 15 MB). Multi-page PDFs are read page by page: pages with an embedded text layer are used directly, scanned pages are rendered and OCR'd.
- **Page detection and clean-up**: the sheet of paper is located in the photo, perspective-corrected, shadow-normalised and rotated upright (EXIF and Tesseract orientation detection).
- **OCR** with Tesseract 5 (LSTM), with an adaptive page-segmentation strategy (see below). Supports English, Hindi, Malayalam and Tamil in the Docker image; other Tesseract languages can be added.
- **Review**: word boxes drawn over the cleaned scan, low-confidence words highlighted, a "check these words" list that jumps to each word in the editor.
- **Understanding**: receipts, invoices and letters are recognised; merchant, date, subtotal, tax and total are extracted with the source line and confidence, and flagged when they need a check (for example when subtotal + tax does not equal the total).
- **Edit**: text editor with auto-fix for common OCR errors (`1O.5O` to `10.50`, split words), find and replace, undo. The original OCR text is never overwritten.
- **Export** from the corrected text: Word (.docx, receipt columns aligned with tab stops), plain text, a clean typeset PDF, or a **searchable PDF** (the page image with an invisible, selectable text layer; for PDF uploads the original pages are kept).
- **Accounts**: "Try it now" creates a guest session with no sign-up (guest data is deleted after 24 hours); a guest can convert to a full account and keep their documents. Every document is visible only to its owner.

## How the OCR pipeline works

```mermaid
flowchart LR
    A[Upload] --> B{PDF?}
    B -- page has text layer --> T[Use embedded text]
    B -- scanned page --> R[Render with PDFium]
    B -- photo --> C[Decode + EXIF rotation]
    C --> D[Find page quadrilateral]
    D --> E[Perspective warp]
    R --> F
    E --> F[Grayscale + shadow removal]
    F --> G[Tesseract psm 3]
    G -- two text columns --> H[Keep column reading order]
    G -- otherwise --> I[Tesseract psm 6]
    I --> J[Lines + paragraphs]
    H --> J
    J --> K[Document type + key fields]
    T --> K
```

The decisions that mattered, each checked against the benchmark below:

| Problem in the original version | Fix | Benchmark effect |
| --- | --- | --- |
| Text came out **one word per line** (Tesseract word boxes joined with `\n`) | Rebuild lines and paragraphs from Tesseract's block / paragraph / line ids; keep wide gaps so `item    price` stays on one line | Readable text, correct Word/TXT exports |
| Right-aligned receipt prices were dropped or garbled by automatic layout analysis (`psm 3`) | Run `psm 3`; if it found genuine side-by-side text columns keep it, otherwise also run `psm 6` (one uniform block) and keep it unless it recovered clearly less text | Receipts read row by row, articles still read column by column |
| Shadows and dim light | Divide the grayscale image by a morphological-closing estimate of the paper background | Low-light receipt CER 42% to 2% |
| Page detection grabbed the bright table top on some photos | Colour-aware "paper" mask (bright *and* unsaturated), two-level Otsu, and a check that every edge of the quadrilateral has contrast | Angled receipt CER 88% to 7% |
| Scanned PDFs failed (PDF bytes were decoded as an image) | Per-page text-layer check, render scanned pages with PDFium | Scanned and mixed PDFs work |
| Sideways phone photos | EXIF transpose on load; Tesseract OSD retry when confidence is low | Rotated pages recovered |
| Tiny crops of receipts in small photos | Upscale pages under 1000 px before OCR | Fewer dropped lines |

### Benchmark

`python backend/manage.py evaluate_ocr` scores the pipeline on images whose text was typed out and checked by hand
(`backend/documents/evaluation/dataset`). **CER** is character error rate (lower is better); **F1** is bag-of-words F1, which ignores reading order.

| Sample | Original CER | Current CER |
| --- | ---: | ---: |
| Clean receipt | 12.0% | 0.9% |
| Tilted invoice | 7.8% | 9.0% |
| Receipt in low light | 42.4% | 2.2% |
| Wrinkled receipt | 16.4% | 1.4% |
| Long supermarket receipt | 9.0% | 3.7% |
| Receipt shot at an angle | 87.7% | 6.6% |
| Two-column article | 0.1% | 0.0% |
| Dense A4 page | 0.3% | 0.0% |
| Typed letter | 4.5% | 0.0% |
| **Mean** | **20.0%** | **2.6%** |
| Bag-of-words F1 | 81.0% | 97.1% |
| Seconds per page (1 CPU core) | 0.58 | 1.11 |

Honest caveats: these nine images were also used to choose the settings, so this is a development score, not a held-out
result; three of the pages are synthetic renders. The pipeline is about twice as slow because many pages get a second
OCR pass, a trade I made for the accuracy gain. Field extraction on the six receipts: total 6/6, date 6/6, merchant 5/6.

## Tech stack

| Layer | Tools |
| --- | --- |
| Frontend | React 18, Vite, Tailwind CSS (light and dark "blueprint" themes), React Router, Axios |
| API | Django 5/6, Django REST Framework, SimpleJWT, django-cors-headers, WhiteNoise |
| Computer vision and OCR | OpenCV, Pillow, Tesseract 5 (pytesseract), PDFium (pypdfium2), optional docTR |
| Documents | python-docx, ReportLab, pypdf |
| Jobs | In-process thread pool (free tier) or Celery + Redis |
| Storage | SQLite or Postgres; local disk or S3/R2 |

## Run it locally

You need Python 3.11+, Node 20+ and Tesseract 5.

- **Windows**: install Tesseract from the [UB Mannheim build](https://github.com/UB-Mannheim/tesseract/wiki), tick the extra languages you want, and either add it to `PATH` or set `TESSERACT_CMD=C:\Program Files\Tesseract-OCR\tesseract.exe`.
- **macOS**: `brew install tesseract tesseract-lang`
- **Ubuntu/Debian**: `sudo apt install tesseract-ocr tesseract-ocr-hin tesseract-ocr-osd`

```bash
# Backend (http://127.0.0.1:8000)
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
python backend/manage.py migrate
python backend/manage.py runserver

# Frontend (http://localhost:5173), in a second terminal
npm install
npm run dev
```

Vite proxies `/api` to Django, so no extra configuration is needed. Open the site and click **Try it now**.

Everything in one container instead: `docker compose up --build` (web, Celery worker, Redis, Postgres) and open http://localhost:8000.

### Tests and evaluation

```bash
cd backend
python manage.py test documents       # 29 tests: pipeline units, API, auth isolation, OCR end to end
python manage.py evaluate_ocr         # CER / WER / F1 / latency on the labelled set
python manage.py evaluate_ocr --max-dim 1280 --json results.json
npm run build                         # from the repository root
```

## Deploy

The recommended free setup is **Vercel for the React app** and **Render for the API** (Docker, because the API needs
the Tesseract binary, which Vercel's serverless functions do not provide).

1. **API on Render**: New > Blueprint > this repository (uses `render.yaml`). After the first deploy, set
   `CORS_ALLOWED_ORIGINS` to your Vercel URL. Optionally set `DATABASE_URL` to a free [Neon](https://neon.tech) Postgres
   database so accounts survive restarts.
2. **Frontend on Vercel**: import the repository, framework preset Vite, and add the environment variable
   `VITE_API_URL=https://<your-service>.onrender.com`. `vercel.json` handles client-side routes.

Things to know about Render's free plan: 512 MB RAM and 0.1 CPU, so a page takes noticeably longer than locally; the
service sleeps after 15 idle minutes and takes about a minute to wake. The frontend handles this: every page load pings
`/api/health/`, and if the server is asleep a panel explains why, counts the seconds and says when it is ready. Uploads
and sign-ins made during the wait are held and sent automatically once it answers (`src/lib/server.js`); and the local disk is wiped on restart, so uploaded images disappear while text stored in Postgres stays.
Set `USE_S3_STORAGE=true` with Cloudflare R2 credentials to keep files too. The Starter plan (0.5 CPU, no sleep) is the
cheapest upgrade.

The same Docker image also serves the React build itself, so a single Render service (without Vercel) works as well.

### Environment variables

See [`.env.example`](.env.example). The important ones: `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`,
`CORS_ALLOWED_ORIGINS`, `DATABASE_URL`, `OCR_MAX_DIM` (default 1600), `OCR_MAX_PDF_PAGES`, `OCR_WORKERS`, `USE_CELERY`,
`GUEST_RETENTION_HOURS`, `USE_S3_STORAGE`.

## API

All endpoints except `health`, `config` and the auth endpoints need `Authorization: Bearer <access token>`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/config/` | Installed OCR languages and limits |
| POST | `/api/auth/guest/` | Start a guest session (returns tokens) |
| POST | `/api/auth/register/` | Create an account, or convert the current guest |
| POST | `/api/auth/token/`, `/api/auth/token/refresh/` | Sign in, refresh |
| GET | `/api/documents/?search=&status=` | Your documents (paginated) |
| GET | `/api/documents/stats/` | Counts, pages read, average confidence |
| POST | `/api/documents/upload/` | Multipart `file`, `languages` (e.g. `en,hi`); OCR runs in the background |
| GET | `/api/documents/{id}/status/` | Poll progress |
| GET / PATCH / DELETE | `/api/documents/{id}/` | Detail (text, fields, word boxes), rename, delete |
| PUT | `/api/documents/{id}/text/` | Save corrected text |
| PATCH | `/api/documents/{id}/fields/` | Confirm or fix extracted fields |
| POST | `/api/documents/{id}/autocorrect/` | Suggested OCR fixes for a text |
| POST | `/api/documents/{id}/reprocess/` | Run OCR again, optionally with other languages |
| POST | `/api/documents/{id}/export/` | `{"format": "txt"\|"docx"\|"pdf", "mode": "clean"\|"searchable"}`, returns the file |
| GET | `/api/documents/{id}/file/{original\|preview}/` | The upload or the cleaned page image |

## Project structure

```
backend/
  config/                     settings, URLs, Celery app
  documents/
    services/
      image_processing.py     page detection, perspective, shadow removal, quality checks
      ocr_pipeline.py         strategy selection, lines and paragraphs
      ocr/                    Tesseract and docTR engine adapters
      pdf_ingestion.py        text layer vs. rendering per PDF page
      document_processing.py  orchestration for one document
      document_understanding.py, layout_analysis.py   type, fields, line items
      export_service.py       TXT, DOCX, clean PDF, searchable PDF
      ocr_cleanup.py          conservative auto-fix
      ocr_evaluation.py       CER, WER, bag-of-words F1
    tasks.py                  thread pool / Celery jobs, stale-job recovery
    evaluation/dataset/       labelled images and ground truth
    tests/                    unit and API tests
src/                          React app (pages, components, API client)
```

## Limitations and next steps

- Handwriting is not supported well: Tesseract is trained on printed text. A handwriting model (TrOCR) on line crops is the natural next step.
- The clean PDF export uses DejaVu fonts, which cannot shape Indic scripts; use Word or the searchable PDF for Hindi, Malayalam or Tamil.
- The benchmark is small and was used for tuning. Next: a held-out set of real phone photos per category, and per-field accuracy tracking.
- Field extraction is rule-based. A learned extractor (layout-aware model or an LLM with structured output) would generalise to more document types.

---

Built by Devasurya M.

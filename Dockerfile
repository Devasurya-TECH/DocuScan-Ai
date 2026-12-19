# DocuScan AI: one image that serves the React app and the Django API.
# Stage 1 builds the frontend; stage 2 is the Python runtime with Tesseract.

FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js tailwind.config.js postcss.config.js ./
COPY public ./public
COPY src ./src
# Leave empty for the single-container deploy (API on the same origin).
ARG VITE_API_URL=
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM python:3.13-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    # Tesseract's OpenMP threads slow it down on shared, fractional CPUs.
    OMP_THREAD_LIMIT=1

# Tesseract 5 with English, Hindi, Malayalam and Tamil models, orientation
# detection (osd), and DejaVu fonts for PDF exports.
RUN apt-get update && apt-get install -y --no-install-recommends \
        tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin tesseract-ocr-mal tesseract-ocr-tam tesseract-ocr-osd \
        fonts-dejavu-core libglib2.0-0 libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt ./
RUN pip install -r requirements.txt

COPY backend ./backend
COPY --from=frontend /app/dist ./dist

WORKDIR /app/backend
RUN DJANGO_SECRET_KEY=collectstatic-only python manage.py collectstatic --noinput \
    && useradd --create-home --uid 1000 app \
    && mkdir -p media \
    && chown -R app:app /app
USER app

EXPOSE 8000
# One process (in-process job queue and stale-job detection live in it),
# several threads for concurrent API requests.
CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn config.wsgi:application --bind 0.0.0.0:${PORT:-8000} --workers 1 --threads 4 --timeout 120 --access-logfile -"]

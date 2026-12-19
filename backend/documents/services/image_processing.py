"""Image loading, page detection and OCR preparation.

Everything here is classical computer vision (OpenCV), so it runs in a few
milliseconds on a CPU-only free-tier server:

1. ``load_image_bytes``  decode an upload and honour the phone's EXIF rotation.
2. ``find_document_quad`` locate the sheet of paper in a photo.
3. ``correct_perspective`` warp that quadrilateral to a flat, top-down page.
4. ``prepare_for_ocr``    resize and remove shadows so Tesseract sees clean text.
"""

from __future__ import annotations

import io

import cv2
import numpy as np
from PIL import Image, ImageOps


# ---------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------

def load_image_bytes(data: bytes) -> np.ndarray:
    """Decode JPEG/PNG bytes into a BGR array, applying EXIF orientation.

    Phones usually store photos sideways and record the rotation in EXIF.
    ``cv2.imdecode`` ignores that flag, which made portrait photos reach OCR
    rotated by 90 degrees. Pillow's ``exif_transpose`` fixes it.
    """
    if not data:
        raise ValueError('The uploaded file is empty.')
    try:
        with Image.open(io.BytesIO(data)) as pil:
            pil = ImageOps.exif_transpose(pil)
            if pil.mode not in ('RGB', 'L'):
                pil = pil.convert('RGB')
            array = np.asarray(pil)
    except Exception as exc:  # Pillow raises many exception types for bad files
        raise ValueError('The file could not be decoded as an image.') from exc
    if array.ndim == 2:
        return cv2.cvtColor(array, cv2.COLOR_GRAY2BGR)
    return cv2.cvtColor(array, cv2.COLOR_RGB2BGR)


def resize_max(image: np.ndarray, max_dim: int) -> np.ndarray:
    """Shrink an image so its longest side is ``max_dim``; never enlarge."""
    height, width = image.shape[:2]
    longest = max(height, width)
    if longest <= max_dim:
        return image
    scale = max_dim / float(longest)
    return cv2.resize(image, (round(width * scale), round(height * scale)), interpolation=cv2.INTER_AREA)


# ---------------------------------------------------------------------------
# Page detection
# ---------------------------------------------------------------------------

_DETECTION_SIZE = 600.0  # boundary search runs on a small copy for speed


def _whiteness(small_bgr: np.ndarray) -> np.ndarray:
    """Bright *and* unsaturated pixels score high: paper, not wood or skin."""
    hsv = cv2.cvtColor(small_bgr, cv2.COLOR_BGR2HSV)
    saturation = hsv[..., 1].astype(np.float32) / 255.0
    value = hsv[..., 2].astype(np.float32)
    white = np.clip(value * (1.0 - saturation), 0, 255).astype(np.uint8)
    return cv2.GaussianBlur(white, (7, 7), 0)


def _paper_mask(white: np.ndarray, level: int) -> np.ndarray:
    """Binary mask of paper-like regions with text holes filled.

    Level 1 is a plain Otsu split. Level 2 runs Otsu again on the bright side
    only, which separates white paper from a bright table top that level 1
    merges with the page.
    """
    threshold, mask = cv2.threshold(white, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    if level == 2:
        bright = white[white > threshold]
        if bright.size > 100:
            second, _ = cv2.threshold(bright.reshape(-1, 1), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            mask = np.where(white > second, 255, 0).astype(np.uint8)
    kernel_size = max(5, int(min(mask.shape) * 0.03)) | 1
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (kernel_size, kernel_size))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    filled = np.zeros_like(mask)
    cv2.drawContours(filled, contours, -1, 255, thickness=cv2.FILLED)
    return filled


def _angles_ok(quad: np.ndarray, low: float = 55, high: float = 125) -> bool:
    points = quad.reshape(4, 2).astype(np.float64)
    for index in range(4):
        previous, corner, following = points[index - 1], points[index], points[(index + 1) % 4]
        first, second = previous - corner, following - corner
        cosine = np.dot(first, second) / (np.linalg.norm(first) * np.linalg.norm(second) + 1e-9)
        angle = np.degrees(np.arccos(np.clip(cosine, -1, 1)))
        if not low <= angle <= high:
            return False
    return True


def _edges_have_contrast(white: np.ndarray, quad: np.ndarray, minimum: float = 18) -> bool:
    """Every side of a real page is brighter just inside than just outside.

    A quadrilateral that swallowed part of the background has at least one
    side running through background on both sides, so it fails this test.
    Sides lying on the photo border are skipped (nothing outside to compare).
    """
    height, width = white.shape
    points = quad.reshape(4, 2).astype(np.float64)
    centre = points.mean(axis=0)
    offset = max(3.0, np.sqrt(cv2.contourArea(quad.astype(np.float32))) * 0.03)
    for index in range(4):
        start, end = points[index], points[(index + 1) % 4]
        direction = end - start
        normal = np.array([-direction[1], direction[0]])
        normal /= np.linalg.norm(normal) + 1e-9
        if np.dot((start + end) / 2 - centre, normal) < 0:
            normal = -normal
        inside, outside = [], []
        for t in np.linspace(0.15, 0.85, 15):
            point = start + t * direction
            for sample, bucket in ((point - normal * offset, inside), (point + normal * offset, outside)):
                if 0 <= sample[0] < width and 0 <= sample[1] < height:
                    bucket.append(white[int(sample[1]), int(sample[0])])
        if len(outside) < 5:
            continue
        if not inside or np.median(inside) - np.median(outside) < minimum:
            return False
    return True


def _quad_from_contour(contour: np.ndarray) -> np.ndarray | None:
    hull = cv2.convexHull(contour)
    perimeter = cv2.arcLength(hull, True)
    for epsilon in (0.02, 0.03, 0.04, 0.05, 0.06):
        approx = cv2.approxPolyDP(hull, epsilon * perimeter, True)
        if len(approx) == 4 and cv2.isContourConvex(approx):
            return approx.reshape(4, 2).astype(np.float32)
    # Torn or serrated receipt edges rarely simplify to 4 points; accept the
    # minimum-area rectangle when the shape is genuinely rectangular.
    rect = cv2.minAreaRect(hull)
    rect_area = max(rect[1][0] * rect[1][1], 1.0)
    if cv2.contourArea(hull) / rect_area >= 0.85:
        return cv2.boxPoints(rect).astype(np.float32)
    return None


def find_document_quad(image: np.ndarray) -> np.ndarray | None:
    """Return the page's four corners in ``image`` coordinates, or ``None``.

    Candidates come from two paper masks and a Canny edge map. The largest
    candidate that has near-right angles, is filled with paper, and has
    contrast along all four edges wins.
    """
    height, width = image.shape[:2]
    scale = _DETECTION_SIZE / max(height, width)
    small = cv2.resize(image, (max(100, int(width * scale)), max(100, int(height * scale))), interpolation=cv2.INTER_AREA)
    area = small.shape[0] * small.shape[1]

    white = _whiteness(small)
    level_one = _paper_mask(white, 1)
    level_two = _paper_mask(white, 2)

    gray = cv2.GaussianBlur(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), (15, 15), 0)
    median = float(np.median(gray))
    edges = cv2.Canny(gray, int(max(0, 0.66 * median)), int(min(255, 1.33 * median)))
    edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (7, 7)))

    candidates = []
    for source in (level_one, level_two):
        candidates += cv2.findContours(source, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]
    candidates += cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)[0]
    candidates = sorted(candidates, key=cv2.contourArea, reverse=True)[:12]

    for contour in candidates:
        contour_area = cv2.contourArea(contour)
        if not area * 0.10 <= contour_area <= area * 0.98:
            continue
        quad = _quad_from_contour(contour)
        if quad is None or not _angles_ok(quad):
            continue
        quad_mask = np.zeros(level_one.shape, np.uint8)
        cv2.fillConvexPoly(quad_mask, quad.astype(np.int32), 255)
        fill = cv2.countNonZero(cv2.bitwise_and(level_one, quad_mask)) / max(cv2.countNonZero(quad_mask), 1)
        if fill < 0.85 or not _edges_have_contrast(white, quad):
            continue
        return (quad / scale).astype(np.float32)
    return None


def page_capture(image: np.ndarray) -> tuple[np.ndarray, dict]:
    """Crop and flatten the page if one is confidently found.

    A scan or screenshot that *is* the page (boundary on the photo frame) is
    left untouched, so we never crop real content away.
    """
    height, width = image.shape[:2]
    quad = find_document_quad(image)
    if quad is None:
        return image, {'mode': 'full_frame', 'reason': 'no_page_boundary_found'}
    coverage = cv2.contourArea(quad) / float(width * height)
    if coverage > 0.92:
        return image, {'mode': 'full_frame', 'reason': 'page_fills_frame', 'coverage': round(coverage, 3)}
    return correct_perspective(image, quad), {'mode': 'perspective_corrected', 'coverage': round(coverage, 3)}


def order_points(points) -> np.ndarray:
    """Order four points as top-left, top-right, bottom-right, bottom-left."""
    pts = np.asarray(points, dtype='float32').reshape(4, 2)
    sums = pts.sum(axis=1)
    diffs = np.diff(pts, axis=1).ravel()
    return np.array([
        pts[np.argmin(sums)],
        pts[np.argmin(diffs)],
        pts[np.argmax(sums)],
        pts[np.argmax(diffs)],
    ], dtype='float32')


def correct_perspective(image: np.ndarray, points) -> np.ndarray:
    rect = order_points(points)
    top_left, top_right, bottom_right, bottom_left = rect
    width = int(max(np.linalg.norm(bottom_right - bottom_left), np.linalg.norm(top_right - top_left)))
    height = int(max(np.linalg.norm(top_right - bottom_right), np.linalg.norm(top_left - bottom_left)))
    width, height = max(width, 100), max(height, 100)
    destination = np.array([[0, 0], [width - 1, 0], [width - 1, height - 1], [0, height - 1]], dtype='float32')
    matrix = cv2.getPerspectiveTransform(rect, destination)
    return cv2.warpPerspective(image, matrix, (width, height), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


# ---------------------------------------------------------------------------
# OCR preparation
# ---------------------------------------------------------------------------

def normalise_illumination(gray: np.ndarray) -> np.ndarray:
    """Divide by an estimate of the paper background to remove shadows.

    A morphological closing erases dark text and keeps the slowly varying
    paper brightness. Dividing by it flattens shadows and glare, which was the
    single biggest accuracy gain in the benchmark (low-light receipt CER
    0.42 -> 0.01).
    """
    kernel_size = max(15, min(gray.shape[:2]) // 40) | 1
    background = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kernel_size, kernel_size)))
    return cv2.divide(gray, background, scale=255)


MIN_OCR_DIM = 1000


def prepare_for_ocr(image: np.ndarray, max_dim: int) -> np.ndarray:
    """Resize, convert to grayscale and flatten lighting. Returns uint8 gray.

    Small crops (a receipt in a 640 px photo) are enlarged first: Tesseract's
    LSTM is trained on text roughly 20-30 px tall and misses smaller lines.
    """
    height, width = image.shape[:2]
    if max(height, width) < MIN_OCR_DIM:
        scale = MIN_OCR_DIM / max(height, width)
        image = cv2.resize(image, (round(width * scale), round(height * scale)), interpolation=cv2.INTER_CUBIC)
    resized = resize_max(image, max_dim)
    gray = resized if resized.ndim == 2 else cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)
    return normalise_illumination(gray)


def assess_quality(image: np.ndarray) -> dict:
    """Cheap, explainable capture-quality signals shown to the user."""
    gray = image if image.ndim == 2 else cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    height, width = gray.shape[:2]
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    contrast = float(np.std(gray))
    warnings = []
    if min(width, height) < 600:
        warnings.append('low_resolution')
    if sharpness < 60:
        warnings.append('blurry')
    if contrast < 32:
        warnings.append('low_contrast')
    return {
        'width': int(width),
        'height': int(height),
        'sharpness': round(sharpness, 1),
        'contrast': round(contrast, 1),
        'brightness': round(float(np.mean(gray)), 1),
        'warnings': warnings,
    }

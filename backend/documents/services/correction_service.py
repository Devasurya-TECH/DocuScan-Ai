"""Human-in-the-loop corrections.

OCR output is never overwritten: edits go to ``corrected_text`` and verified
field values are stored next to the machine-extracted evidence, so the
original prediction stays available for evaluation.
"""

from copy import deepcopy

EDITABLE_FIELDS = {
    'vendor', 'date', 'invoice_number', 'receipt_number', 'subtotal', 'tax', 'discount', 'total', 'currency',
}


def save_text(document, text):
    original = document.extracted_text or ''
    document.corrected_text = None if text == original else text
    document.save(update_fields=['corrected_text', 'updated_at'])
    return document


def verify_fields(document, values):
    unknown = set(values) - EDITABLE_FIELDS
    if unknown:
        raise ValueError(f'Unsupported field: {", ".join(sorted(unknown))}')
    data = deepcopy(document.document_data or {})
    fields = data.setdefault('fields', {})
    for name, value in values.items():
        previous = fields.get(name) or {}
        fields[name] = {
            **previous,
            'value': value.strip() or None,
            'machine_value': previous.get('machine_value', previous.get('value')),
            'confidence': 1.0,
            'needs_review': False,
            'verified_by_user': True,
        }
    document.document_data = data
    document.save(update_fields=['document_data', 'updated_at'])
    return document

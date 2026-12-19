"""Rule-based document understanding: type and key fields from OCR lines.

Every field keeps the id of the line it came from and that line's OCR
confidence, so the UI can flag values that need a human check. Rules are used
deliberately: they are transparent, need no training data, and are good
enough for receipts and invoices with a clear "TOTAL" line.
"""

import re

# 1,234.56 / 1234.56 / 30,51 (OCR often reads a decimal point as a comma)
_AMOUNT = r'(?P<amount>(?:\d{1,3}(?:,\d{3})+|\d+)[.,]\d{2})(?![\d,])'


def _parse_amount(raw):
    if raw[-3] == ',':
        return float(raw[:-3].replace(',', '').replace('.', '') + '.' + raw[-2:])
    return float(raw.replace(',', ''))
MONEY_PATTERN = re.compile(r'(?P<currency>[$€£₹]|USD|EUR|GBP|INR|Rs\.?)\s?' + _AMOUNT, re.IGNORECASE)
BARE_AMOUNT_PATTERN = re.compile(r'(?<![\d.,])' + _AMOUNT)

# Supports both spelled-out dates (e.g., 24 May 2024, May 24, 2024) and numeric dates (2024-05-24, 24/05/2024, 05/24/2024)
MONTHS = r'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
DATE_PATTERNS = [
    re.compile(rf'\b\d{{1,2}}[-/\s]+(?:{MONTHS})[-/\s,]+(?:19|20)\d{{2}}\b', re.IGNORECASE),     # 24 May 2024
    re.compile(rf'\b(?:{MONTHS})[-/\s]+\d{{1,2}}[-/\s,]+(?:19|20)\d{{2}}\b', re.IGNORECASE),     # May 24, 2024
    re.compile(r'\b(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}\b'),                                   # 2024-05-24
    re.compile(r'\b\d{1,2}[-/.]\d{1,2}[-/.](?:19|20)?\d{2}\b'),                                   # 24/05/2024 or 03/14/2026
]

# Identifiers must contain a digit, so "INVOICE TOTAL" is not read as invoice number "TOTAL".
_ID = r'([A-Z0-9\-\/]*\d[A-Z0-9\-\/]*)'
INVOICE_PATTERN = re.compile(r'\b(?:tax\s+)?(?:invoice|bill|inv\.?)(?:\s*(?:no\.?|number|#|:|-))*\s*' + _ID + r'\b', re.IGNORECASE)
RECEIPT_PATTERN = re.compile(r'\b(?:receipt|order|sale|trans(?:action)?)(?:\s*(?:no\.?|number|#|:|-))*\s*' + _ID + r'\b', re.IGNORECASE)

TOTAL_KEYWORDS = {
    'subtotal': re.compile(r'\b(?:sub\s*-?\s*total|net\s*amount)\b', re.IGNORECASE),
    'tax': re.compile(r'\b(?:tax|vat|gst|cgst|sgst|igst)\b', re.IGNORECASE),
    'discount': re.compile(r'\b(?:discount|savings?|rebate)\b', re.IGNORECASE),
    'total': re.compile(r'\b(?:grand\s*total|invoice\s*total|total\s*due|amount\s*(?:due|payable)|balance\s*due|net\s*payable|total)\b', re.IGNORECASE),
}
# Lines that mention "total" but are not the amount the customer paid.
NOT_GRAND_TOTAL = re.compile(r'\b(?:sub\s*-?\s*total|saving|saved|merchandise|items?|qty|quantity|tax|discount|gross)\b', re.IGNORECASE)

def _field(value=None, source_line_ids=None, confidence=0.0, needs_review=True):
    return {
        'value': value,
        'source_line_ids': source_line_ids or [],
        'confidence': round(float(confidence), 4),
        'needs_review': needs_review,
    }


def _line_money(line):
    """Amount on a line: a currency-marked value, else the last bare 0.00 value (not a percentage)."""
    match = MONEY_PATTERN.search(line['text'])
    if not match:
        bare = [m for m in BARE_AMOUNT_PATTERN.finditer(line['text']) if not line['text'][m.end():m.end() + 1] == '%']
        match = bare[-1] if bare else None
    if not match:
        return None
    currency = match.groupdict().get('currency')
    return {
        'amount': _parse_amount(match.group('amount')),
        'currency': currency.strip() if currency else None,
        'source_line_id': line['id'],
        'confidence': line['confidence'],
    }


def _find_keyword_amount(lines, keyword):
    for line in lines:
        if TOTAL_KEYWORDS[keyword].search(line['text']):
            money = _line_money(line)
            if money:
                return money
    return None


RECEIPT_CUES = re.compile(r'\b(?:cashier|register|terminal|till|store|lane|change|cash|visa|mastercard|debit|credit\s*card|approved|auth(?:orization)?|thank\s+you)\b', re.IGNORECASE)


def classify_document(layout):
    """Receipt, invoice, letter, form or general document, from text cues."""
    lines = layout.get('lines', [])
    text = ' '.join(line['text'] for line in lines).lower()
    if re.search(r'\btax\s+invoice\b|\binvoice\s*(?:no|number|#|date)\b|\bbill\s+to\b|\bdue\s+date\b|\bgstin\b', text) or (
        re.search(r'\binvoice\b', text) and any(TOTAL_KEYWORDS['total'].search(line['text']) for line in lines)
    ):
        return {'type': 'invoice', 'confidence': 0.85, 'needs_review': False}

    score = 0.0
    if re.search(r'\breceipt\b', text):
        score += 0.4
    if any(TOTAL_KEYWORDS['total'].search(line['text']) and _line_money(line) for line in lines):
        score += 0.3
    if re.search(r'\bsub\s*-?\s*total\b|\btax\b', text):
        score += 0.2
    if RECEIPT_CUES.search(text):
        score += 0.15
    if layout.get('tables'):
        score += 0.15
    if score >= 0.5:
        return {'type': 'receipt', 'confidence': round(min(score, 1.0), 2), 'needs_review': score < 0.7}

    if re.search(r'\bdear\s+[a-z]+', text) or re.search(r'\byours\s+(?:sincerely|faithfully|truly)\b', text):
        return {'type': 'letter', 'confidence': 0.8, 'needs_review': False}
    if len(re.findall(r'\b(?:name|signature|applicant|date of birth|address|declaration)\s*[:_]', text)) >= 2:
        return {'type': 'form', 'confidence': 0.7, 'needs_review': True}
    return {'type': 'general_document', 'confidence': 0.5, 'needs_review': False}


def _vendor(layout, document_type):
    if document_type not in {'receipt', 'invoice'}:
        return _field()
    candidates = []
    for line in layout.get('lines', [])[:5]:
        text = line['text'].strip()
        alpha = ''.join(character for character in text if character.isalpha())
        if len(alpha) >= 3 and not re.search(r'\b(receipt|invoice|tax|total|date|phone|ph|tel|address|road|st|street)\b', text, re.IGNORECASE):
            upper_ratio = sum(character.isupper() for character in alpha) / len(alpha)
            if upper_ratio >= 0.50:
                candidates.append(line)
    if not candidates:
        return _field()
    line = candidates[0]
    return _field(line['text'], [line['id']], line['confidence'], line['confidence'] < 0.85)


def _identifier(lines, pattern):
    for line in lines:
        match = pattern.search(line['text'])
        if match and match.group(1):
            return _field(match.group(1), [line['id']], line['confidence'], line['confidence'] < 0.85)
    return _field()


def _date(lines):
    for line in lines:
        for pat in DATE_PATTERNS:
            match = pat.search(line['text'])
            if match:
                return _field(match.group(0), [line['id']], line['confidence'], line['confidence'] < 0.85)
    return _field()


def _grand_total(lines):
    """The amount paid: the largest amount on a 'total' line that is not a subtotal/tax/savings line."""
    candidates = []
    for line in lines:
        if TOTAL_KEYWORDS['total'].search(line['text']) and not NOT_GRAND_TOTAL.search(line['text']):
            money = _line_money(line)
            if money:
                candidates.append(money)
    return max(candidates, key=lambda item: item['amount']) if candidates else None


def _financial_field(lines, key):
    if key == 'total':
        found = _grand_total(lines)
    elif key == 'discount':
        # Prefer a summary line ("TOTAL SAVINGS") over the first coupon line.
        summary = [line for line in lines if TOTAL_KEYWORDS['total'].search(line['text'])]
        found = _find_keyword_amount(summary, key) or _find_keyword_amount(lines, key)
    else:
        found = _find_keyword_amount(lines, key)
    if not found:
        return _field()
    return _field(found['amount'], [found['source_line_id']], found['confidence'], found['confidence'] < 0.85)


def _currency(lines):
    for line in lines:
        found = _line_money(line)
        if found and found['currency']:
            return _field(found['currency'], [found['source_line_id']], found['confidence'], found['confidence'] < 0.85)
    return _field()


def _items(layout):
    """
    Extract line items from detected table rows, preserving columns and cell values.
    """
    items = []
    for table in layout.get('tables', []):
        for row in table['rows']:
            cells = row['cells']
            if len(cells) == 2:
                items.append({
                    'description': cells[0]['text'],
                    'amount': cells[1]['text'],
                    'source_line_id': row['line_id'],
                    'needs_review': True,
                })
            elif len(cells) > 2:
                items.append({
                    'description': cells[0]['text'],
                    'quantity': cells[1]['text'] if len(cells) >= 3 else '',
                    'unit_price': cells[2]['text'] if len(cells) >= 4 else '',
                    'amount': cells[-1]['text'],
                    'source_line_id': row['line_id'],
                    'needs_review': True,
                })
    return items


def understand_document(layout):
    """Return document type, key fields, line items and review flags.

    Money fields are only extracted for receipts and invoices; for a letter a
    stray "total" in a sentence would otherwise become a bogus amount.
    """
    lines = layout.get('lines', [])
    classification = classify_document(layout)
    document_type = classification['type']
    financial = document_type in {'receipt', 'invoice'}

    fields = {'date': _date(lines)}
    if financial:
        fields.update({
            'vendor': _vendor(layout, document_type),
            'invoice_number': _identifier(lines, INVOICE_PATTERN),
            'receipt_number': _identifier(lines, RECEIPT_PATTERN),
            'subtotal': _financial_field(lines, 'subtotal'),
            'tax': _financial_field(lines, 'tax'),
            'discount': _financial_field(lines, 'discount'),
            'total': _financial_field(lines, 'total'),
            'currency': _currency(lines),
        })
    review_flags = []
    if financial:
        review_flags += [f'{name}_not_found' for name in ('vendor', 'total') if fields[name]['value'] is None]
        if fields['subtotal']['value'] is not None and fields['total']['value'] is not None:
            expected = fields['subtotal']['value'] + (fields['tax']['value'] or 0)
            if abs(expected - fields['total']['value']) > 0.05 and fields['discount']['value'] is None:
                review_flags.append('totals_do_not_add_up')
    return {
        'version': 2,
        'document_type': classification,
        'fields': fields,
        'items': _items(layout) if financial else [],
        'review_flags': review_flags,
    }

"""Which writing systems appear in the extracted text (Latin, Devanagari...)."""

from collections import Counter

SCRIPTS = {
    'latin': ((0x0041, 0x024F), 'en'),
    'devanagari': ((0x0900, 0x097F), 'hi'),
    'bengali': ((0x0980, 0x09FF), 'bn'),
    'gurmukhi': ((0x0A00, 0x0A7F), 'pa'),
    'gujarati': ((0x0A80, 0x0AFF), 'gu'),
    'tamil': ((0x0B80, 0x0BFF), 'ta'),
    'telugu': ((0x0C00, 0x0C7F), 'te'),
    'kannada': ((0x0C80, 0x0CFF), 'kn'),
    'malayalam': ((0x0D00, 0x0D7F), 'ml'),
    'arabic': ((0x0600, 0x06FF), 'ar'),
    'cyrillic': ((0x0400, 0x052F), 'ru'),
}


def identify_scripts(text):
    """Return the share of letters belonging to each script."""
    counts = Counter()
    for character in text or '':
        codepoint = ord(character)
        for script, ((low, high), _) in SCRIPTS.items():
            if low <= codepoint <= high:
                counts[script] += 1
                break
    if not counts:
        return {'primary_script': None, 'primary_language': None, 'scripts': {}}
    primary, _ = counts.most_common(1)[0]
    total = sum(counts.values())
    return {
        'primary_script': primary,
        'primary_language': SCRIPTS[primary][1],
        'scripts': {name: round(amount / total, 4) for name, amount in counts.most_common()},
    }

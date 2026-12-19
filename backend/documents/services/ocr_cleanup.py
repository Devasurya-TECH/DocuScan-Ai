"""Conservative OCR clean-up ("Auto-fix").

Rules are deliberately cautious: names, codes and amounts are worth more than
a perfectly spelled sentence, so this only fixes errors that OCR commonly
makes and that a reader would agree are errors:

1. Re-joins words hyphenated across a line break ("docu-\\nment").
2. Fixes letter/digit confusions *inside numbers* ("1O.5O" -> "10.50").
3. Removes spaces OCR inserts inside amounts ("$ 12 . 50" -> "$12.50").
4. Spell-corrects lowercase words of 5+ letters that have exactly one
   dictionary candidate at edit distance 1. Capitalised words (likely names),
   words with digits and short words are never touched.

Every change is returned so the UI can show what happened and offer Undo.
"""

from __future__ import annotations

import logging
import re

logger = logging.getLogger(__name__)

_checker = None


def _spell():
    global _checker
    if _checker is None:
        try:
            from spellchecker import SpellChecker
            _checker = SpellChecker(distance=1)
        except Exception as exc:  # optional dependency
            logger.warning('Spell checker unavailable: %s', exc)
            _checker = False
    return _checker or None


DIGIT_LOOKALIKES = str.maketrans({'O': '0', 'o': '0', 'l': '1', 'I': '1', 'S': '5', 'B': '8'})
NUMBER_WITH_LOOKALIKES = re.compile(r'(?<![A-Za-z])(?=[\dOolISB.,]*\d)[\dOolISB]+(?:[.,][\dOolISB]{2})(?![A-Za-z])')


def _record(changes, kind, before, after):
    changes.append({'type': kind, 'original': before, 'replacement': after})


def autocorrect_text(text: str):
    if not text:
        return text, []
    changes = []

    def join_hyphen(match):
        merged = match.group(1) + match.group(2)
        _record(changes, 'hyphenation', match.group(0), merged)
        return merged
    text = re.sub(r'\b([A-Za-z]{2,})-\n\s*([a-z]{2,})\b', join_hyphen, text)

    def fix_amount_spaces(match):
        fixed = re.sub(r'\s+', '', match.group(0))
        _record(changes, 'amount_spacing', match.group(0), fixed)
        return fixed
    text = re.sub(r'[$€£₹]\s+\d+(?:\s*[.,]\s*\d{2})?|\b\d+\s+\.\s*\d{2}\b|\b\d+\s*\.\s+\d{2}\b', fix_amount_spaces, text)

    def fix_lookalikes(match):
        token = match.group(0)
        fixed = token.translate(DIGIT_LOOKALIKES)
        if fixed != token:
            _record(changes, 'digit_lookalike', token, fixed)
        return fixed
    text = NUMBER_WITH_LOOKALIKES.sub(fix_lookalikes, text)

    spell = _spell()
    if spell:
        def fix_word(match):
            word = match.group(0)
            if word in spell:
                return word
            candidates = spell.candidates(word) or set()
            candidates.discard(word)
            if len(candidates) == 1:
                replacement = candidates.pop()
                _record(changes, 'spelling', word, replacement)
                return replacement
            return word
        text = re.sub(r'(?<![\w@./-])[a-z]{5,}(?![\w@/-])', fix_word, text)
    return text, changes

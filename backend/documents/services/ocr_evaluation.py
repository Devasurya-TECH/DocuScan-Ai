"""Accuracy metrics against hand-checked ground truth.

OCR confidence is the model's opinion of itself, not accuracy. These metrics
compare extracted text with a verified transcription:

* CER  character error rate = edit distance / reference length (order-sensitive)
* WER  word error rate, same at word level
* F1   bag-of-words F1: did we recover the right words, ignoring reading order.
       Useful for receipts, where "item ... price" order is ambiguous.
"""

import re
from collections import Counter


def normalize_text(value):
    return re.sub(r'\s+', ' ', value or '').strip().lower()


def levenshtein_distance(reference, hypothesis):
    if len(reference) < len(hypothesis):
        reference, hypothesis = hypothesis, reference
    previous = list(range(len(hypothesis) + 1))
    for i, ref_item in enumerate(reference, start=1):
        current = [i]
        for j, hyp_item in enumerate(hypothesis, start=1):
            current.append(min(current[-1] + 1, previous[j] + 1, previous[j - 1] + (ref_item != hyp_item)))
        previous = current
    return previous[-1]


def error_rate(reference, hypothesis, unit='character'):
    reference, hypothesis = normalize_text(reference), normalize_text(hypothesis)
    if not reference:
        return None
    if unit == 'word':
        reference, hypothesis = reference.split(), hypothesis.split()
    elif unit != 'character':
        raise ValueError("unit must be 'character' or 'word'")
    return levenshtein_distance(list(reference), list(hypothesis)) / len(reference)


def bag_of_words_f1(reference, hypothesis):
    tokens = lambda text: Counter(re.findall(r'[a-z0-9]+', (text or '').lower()))
    ref, hyp = tokens(reference), tokens(hypothesis)
    true_positives = sum((ref & hyp).values())
    if not true_positives:
        return 0.0
    precision = true_positives / sum(hyp.values())
    recall = true_positives / sum(ref.values())
    return 2 * precision * recall / (precision + recall)


def evaluate(reference, hypothesis):
    return {
        'cer': error_rate(reference, hypothesis),
        'wer': error_rate(reference, hypothesis, 'word'),
        'f1': bag_of_words_f1(reference, hypothesis),
    }

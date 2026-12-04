from __future__ import annotations

import re
import unicodedata
from typing import Any


MAX_QUERY_LENGTH = 5000
PREPROCESSING_VERSION = "1.0.0"

ZERO_WIDTH_PATTERN = re.compile(r"[\u200B-\u200D\uFEFF]")
CONTROL_PATTERN = re.compile(r"[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]")
WHITESPACE_PATTERN = re.compile(r"\s+")
REPEATED_PUNCTUATION_PATTERN = re.compile(r"([!?.,])\1{1,}")

CONTRACTIONS = {
    "what's": "what is",
    "where's": "where is",
    "when's": "when is",
    "who's": "who is",
    "how's": "how is",
    "can't": "cannot",
    "won't": "will not",
    "wouldn't": "would not",
    "couldn't": "could not",
    "shouldn't": "should not",
    "don't": "do not",
    "doesn't": "does not",
    "didn't": "did not",
    "isn't": "is not",
    "aren't": "are not",
    "wasn't": "was not",
    "weren't": "were not",
    "haven't": "have not",
    "hasn't": "has not",
    "hadn't": "had not",
    "i'm": "i am",
    "you're": "you are",
    "we're": "we are",
    "they're": "they are",
    "i've": "i have",
    "we've": "we have",
    "they've": "they have",
    "i'll": "i will",
    "you'll": "you will",
    "we'll": "we will",
    "they'll": "they will",
    "i'd": "i would",
    "you'd": "you would",
    "we'd": "we would",
    "it's": "it is",
    "that's": "that is",
    "there's": "there is",
}
CONTRACTION_PATTERN = re.compile(
    r"\b(" + "|".join(
        re.escape(item)
        for item in sorted(CONTRACTIONS, key=len, reverse=True)
    ) + r")\b",
    re.IGNORECASE,
)

POLITE_PREFIXES = (
    "could you please",
    "can you please",
    "would you please",
    "please",
    "could you",
    "can you",
    "would you",
)

NEGATION_TERMS = {
    "not", "no", "never", "cannot", "without",
    "neither", "nor", "nothing", "nobody", "nowhere",
}

TOKEN_PATTERN = re.compile(
    r"[^\W_]+(?:['’-][^\W_]+)*(?:[-_/][^\W_]+)*",
    re.UNICODE,
)


def _validate_query(query: Any) -> str:
    if not isinstance(query, str):
        raise ValueError("Query must be a string.")
    query = query.strip()
    if not query:
        raise ValueError("Query cannot be empty.")
    if len(query) > MAX_QUERY_LENGTH:
        raise ValueError("Query exceeds maximum permitted length.")
    return query


def _replace(query: str, pattern: re.Pattern, replacement: str):
    result = pattern.sub(replacement, query)
    return result, result != query


def _expand_contractions(query: str):
    result = CONTRACTION_PATTERN.sub(
        lambda match: CONTRACTIONS[match.group(0).lower()],
        query,
    )
    return result, result != query


def _remove_polite_prefix(query: str):
    folded = query.casefold()
    for prefix in POLITE_PREFIXES:
        if folded.startswith(prefix + " "):
            candidate = query[len(prefix):].strip()
            if candidate:
                return candidate, True
    return query, False


def _detect_query_type(query: str) -> str:
    value = query.strip().casefold()
    if not value:
        return "fragment"
    if value.endswith("?"):
        return "question"

    command_prefixes = (
        "show me", "tell me", "explain", "find", "check",
        "track", "compare", "list", "give me", "help me",
        "please",
    )
    if any(value.startswith(prefix) for prefix in command_prefixes):
        return "command"

    question_prefixes = {
        "what", "where", "when", "why", "who", "how",
        "which", "is", "are", "can", "could", "does",
        "do", "will", "would",
    }
    first_word = value.split()[0]
    if first_word in question_prefixes:
        return "question"
    if len(value.split()) <= 3:
        return "fragment"
    return "statement"


def preprocess_query(query: str) -> dict:
    original = _validate_query(query)
    normalized = original
    modifications = []

    value = unicodedata.normalize("NFKC", normalized)
    if value != normalized:
        modifications.append("unicode_normalization")
    normalized = value

    value = ZERO_WIDTH_PATTERN.sub("", normalized)
    value = CONTROL_PATTERN.sub(" ", value)
    if value != normalized:
        modifications.append("invisible_character_cleanup")
    normalized = value

    value = normalized.translate(str.maketrans({
        "\u2018": "'", "\u2019": "'",
        "\u201C": '"', "\u201D": '"',
        "\u2013": "-", "\u2014": "-",
    }))
    if value != normalized:
        modifications.append("quote_normalization")
    normalized = value

    value = WHITESPACE_PATTERN.sub(" ", normalized).strip()
    if value != normalized:
        modifications.append("whitespace_normalization")
    normalized = value

    normalized, changed = _expand_contractions(normalized)
    if changed:
        modifications.append("contraction_expansion")

    normalized, changed = _replace(
        normalized, REPEATED_PUNCTUATION_PATTERN, r"\1"
    )
    if changed:
        modifications.append("punctuation_normalization")

    normalized, changed = _remove_polite_prefix(normalized)
    if changed:
        modifications.append("polite_prefix_removal")

    value = WHITESPACE_PATTERN.sub(" ", normalized).strip()
    if value != normalized:
        modifications.append("final_whitespace_normalization")
    normalized = value

    if not normalized:
        raise ValueError("Query contains no meaningful content.")

    tokens = TOKEN_PATTERN.findall(normalized)
    has_negation = any(token.casefold() in NEGATION_TERMS for token in tokens)

    return {
        "original_query": original,
        "normalized_query": normalized,
        "query_type": _detect_query_type(normalized),
        "tokens": tokens,
        "has_negation": has_negation,
        "was_modified": normalized != original,
        "modifications": modifications,
        "preprocessing_version": PREPROCESSING_VERSION,
    }

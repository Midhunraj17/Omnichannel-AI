from __future__ import annotations

import re

from typing import Any


VERIFIER_VERSION = "1.0.0"

MINIMUM_SUPPORT_RATIO = 0.60

MINIMUM_CLAIM_TERMS = 3

OPEN_DOCUMENT_TAG = "<retrieved_document>"

CLOSE_DOCUMENT_TAG = "</retrieved_document>"

ABSTENTION_MESSAGE = (
    "I'm sorry, but I couldn't verify the information "
    "needed to answer your question from the available "
    "Knowledge Base. Please contact our support team "
    "for accurate confirmation."
)


STOP_WORDS = {
    "a", "an", "the", "and", "or", "but",
    "is", "are", "was", "were", "be", "been",
    "being", "to", "of", "in", "on", "at",
    "for", "from", "with", "by", "as",
    "it", "its", "this", "that", "these",
    "those", "you", "your", "we", "our",
    "they", "their", "them", "he", "she",
    "his", "her", "i", "me", "my",
    "can", "could", "would", "should",
    "will", "shall", "may", "might",
    "must", "do", "does", "did",
    "have", "has", "had",
    "not", "no", "yes",
    "if", "then", "than", "when",
    "where", "what", "which", "who",
    "how", "why", "while",
    "also", "very", "more", "most",
    "some", "any", "all", "each",
    "other", "such", "only",
    "please", "thank", "thanks",
    "help", "here", "there",
    "about", "into", "after",
    "before", "during", "through",
    "yourself", "ourselves",
}


NUMBER_NORMALIZATION = {
    "zero": "0",
    "one": "1",
    "two": "2",
    "three": "3",
    "four": "4",
    "five": "5",
    "six": "6",
    "seven": "7",
    "eight": "8",
    "nine": "9",
    "ten": "10",
    "eleven": "11",
    "twelve": "12",
    "thirteen": "13",
    "fourteen": "14",
    "fifteen": "15",
    "sixteen": "16",
    "seventeen": "17",
    "eighteen": "18",
    "nineteen": "19",
    "twenty": "20",
    "thirty": "30",
    "forty": "40",
    "fifty": "50",
    "sixty": "60",
    "seventy": "70",
    "eighty": "80",
    "ninety": "90",
}


def _normalize_tokens(text: str) -> list[str]:

    tokens = re.findall(
        r"[a-zA-Z0-9]+",
        text.casefold(),
    )

    normalized = []

    for token in tokens:

        token = NUMBER_NORMALIZATION.get(
            token,
            token,
        )

        if token in STOP_WORDS:
            continue

        if len(token) < 2:
            continue

        normalized.append(token)

    return normalized


def _extract_knowledge_documents(
    knowledge_context: str | None,
) -> list[str]:

    if not isinstance(knowledge_context, str):
        return []

    if not knowledge_context.strip():
        return []

    pattern = re.compile(
        re.escape(OPEN_DOCUMENT_TAG)
        + r"(.*?)"
        + re.escape(CLOSE_DOCUMENT_TAG),
        re.DOTALL,
    )

    matches = pattern.findall(
        knowledge_context
    )

    documents = []

    for content in matches:

        cleaned = content.strip()

        if cleaned:
            documents.append(cleaned)

    return documents


def _split_answer_claims(
    response: str,
) -> list[str]:

    if not isinstance(response, str):
        return []

    response = response.strip()

    if not response:
        return []

    segments = re.split(
        r"(?<=[.!?])\s+|\n+",
        response,
    )

    claims = []

    for segment in segments:

        cleaned = re.sub(
            r"^\s*(?:[-*]|\d+[.)])\s*",
            "",
            segment,
        ).strip()

        if not cleaned:
            continue

        tokens = _normalize_tokens(
            cleaned
        )

        if len(tokens) < MINIMUM_CLAIM_TERMS:
            continue

        claims.append(cleaned)

    return claims


def _calculate_support_ratio(
    claim_tokens: list[str],
    evidence_tokens: set[str],
) -> float:

    if not claim_tokens:
        return 1.0

    matched = sum(
        1
        for token in claim_tokens
        if token in evidence_tokens
    )

    return matched / len(claim_tokens)


def verify_grounded_answer(
    *,
    response: str,
    knowledge_context: str | None,
    knowledge_base_enabled: bool,
) -> dict[str, Any]:

    """
    Verify generated answer claims against retrieved
    Knowledge Base document content.

    This verifier uses deterministic lexical evidence
    coverage. It does not claim formal semantic entailment.

    If Knowledge Base grounding is disabled, verification
    is marked as not required.

    If grounding is enabled, every substantive claim must
    meet the configured evidence coverage threshold.
    """

    if not isinstance(response, str):
        response = ""

    if not knowledge_base_enabled:

        return {
            "verified": True,
            "abstained": False,
            "status": "not_required",
            "method": "disabled",
            "verifier_version": VERIFIER_VERSION,
            "claim_count": 0,
            "supported_claim_count": 0,
            "unsupported_claim_count": 0,
            "unsupported_claim_indices": [],
            "minimum_support_ratio": MINIMUM_SUPPORT_RATIO,
            "source_document_count": 0,
        }

    claims = _split_answer_claims(
        response
    )

    documents = _extract_knowledge_documents(
        knowledge_context
    )

    evidence_tokens = set()

    for document in documents:

        evidence_tokens.update(
            _normalize_tokens(document)
        )

    if not claims:

        return {
            "verified": True,
            "abstained": False,
            "status": "no_factual_claims",
            "method": "lexical_evidence_coverage",
            "verifier_version": VERIFIER_VERSION,
            "claim_count": 0,
            "supported_claim_count": 0,
            "unsupported_claim_count": 0,
            "unsupported_claim_indices": [],
            "minimum_support_ratio": MINIMUM_SUPPORT_RATIO,
            "source_document_count": len(documents),
        }

    unsupported_indices = []

    supported_count = 0

    for index, claim in enumerate(
        claims,
        start=1,
    ):

        claim_tokens = _normalize_tokens(
            claim
        )

        support_ratio = _calculate_support_ratio(
            claim_tokens,
            evidence_tokens,
        )

        if (
            len(claim_tokens) >= MINIMUM_CLAIM_TERMS
            and support_ratio >= MINIMUM_SUPPORT_RATIO
            and documents
        ):

            supported_count += 1

        else:

            unsupported_indices.append(index)

    unsupported_count = len(
        unsupported_indices
    )

    abstained = unsupported_count > 0

    return {
        "verified": not abstained,
        "abstained": abstained,
        "status": (
            "abstained"
            if abstained
            else "verified"
        ),
        "method": "lexical_evidence_coverage",
        "verifier_version": VERIFIER_VERSION,
        "claim_count": len(claims),
        "supported_claim_count": supported_count,
        "unsupported_claim_count": unsupported_count,
        "unsupported_claim_indices": unsupported_indices,
        "minimum_support_ratio": MINIMUM_SUPPORT_RATIO,
        "source_document_count": len(documents),
    }
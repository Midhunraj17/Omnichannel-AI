from __future__ import annotations

import re

from app.services.query_preprocessing import preprocess_query


MAX_QUERY_VARIANTS = 3

STOP_WORDS = {
    "a", "an", "the", "is", "are", "am", "was", "were", "be", "been",
    "being", "do", "does", "did", "what", "where", "when", "why", "who",
    "how", "which", "can", "could", "would", "will", "should", "may",
    "might", "please", "you", "your", "my", "me", "i", "we", "our",
    "they", "them", "their", "he", "she", "it", "this", "that", "these",
    "those", "to", "of", "for", "on", "in", "at", "with", "from", "and",
    "or", "but", "about", "tell", "show", "explain", "help",
}

# Deliberately conservative, domain-neutral support vocabulary.
# Synonyms are appended as retrieval hints; the customer's original meaning
# and the primary query are never replaced.
SYNONYM_GROUPS = {
    "refund": ("reimbursement", "money back"),
    "reimbursement": ("refund", "money back"),
    "return": ("send back", "exchange"),
    "order": ("purchase",),
    "purchase": ("order",),
    "shipping": ("delivery", "dispatch"),
    "delivery": ("shipping", "shipment"),
    "shipment": ("delivery", "shipping"),
    "login": ("sign in", "log in"),
    "password": ("passcode", "credentials"),
    "payment": ("transaction", "charge"),
    "invoice": ("bill", "receipt"),
    "subscription": ("membership", "plan"),
    "cancel": ("cancellation", "terminate"),
    "cancellation": ("cancel",),
    "account": ("profile",),
    "complaint": ("issue", "problem"),
    "issue": ("problem",),
    "problem": ("issue",),
    "warranty": ("guarantee",),
    "guarantee": ("warranty",),
}

TOKEN_PATTERN = re.compile(
    r"[^\W_]+(?:['’-][^\W_]+)*(?:[-_/][^\W_]+)*",
    re.UNICODE,
)
IDENTIFIER_PATTERN = re.compile(
    r"\b(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{5,}\b",
)


def _keyword_query(normalized_query: str, tokens: list[str]) -> str:
    identifiers = IDENTIFIER_PATTERN.findall(normalized_query)
    meaningful = [
        token for token in tokens
        if token.casefold() not in STOP_WORDS or token in identifiers
    ]
    # Do not create a second variant that is less informative than the
    # original, or remove a negation from the customer's intent.
    if len(meaningful) < 2:
        return ""
    return " ".join(meaningful)


def _synonym_query(normalized_query: str, tokens: list[str], has_negation: bool) -> str:
    # A synonym-expanded query can blur polarity. Keep negative queries
    # strictly literal and let the primary/keyword variants retrieve them.
    if has_negation:
        return ""

    hints = []
    seen = set()
    for token in tokens:
        for synonym in SYNONYM_GROUPS.get(token.casefold(), ()):
            folded = synonym.casefold()
            if folded not in seen and folded not in normalized_query.casefold():
                seen.add(folded)
                hints.append(synonym)

    if not hints:
        return ""

    return f"{normalized_query} ({' '.join(hints)})"


def expand_query(query: str) -> dict:
    """
    Produce a small, bounded set of intent-preserving retrieval queries.

    Expansion is deterministic and local: no generative model call, no
    additional tenant data access, and no rewriting of the primary query.
    """
    processed = preprocess_query(query)
    primary = processed["normalized_query"]
    tokens = processed["tokens"]
    variants = [{
        "query": primary,
        "variant_type": "primary",
    }]

    keyword = _keyword_query(primary, tokens)
    if keyword and keyword.casefold() != primary.casefold():
        variants.append({
            "query": keyword,
            "variant_type": "keyword",
        })

    synonym = _synonym_query(primary, tokens, processed["has_negation"])
    if (
        synonym
        and synonym.casefold() not in {item["query"].casefold() for item in variants}
        and len(variants) < MAX_QUERY_VARIANTS
    ):
        variants.append({
            "query": synonym,
            "variant_type": "synonym",
        })

    return {
        "original_query": processed["original_query"],
        "normalized_query": primary,
        "query_type": processed["query_type"],
        "has_negation": processed["has_negation"],
        "tokens": processed["tokens"],
        "was_modified": processed["was_modified"],
        "modifications": processed["modifications"],
        "variants": variants[:MAX_QUERY_VARIANTS],
        "expansion_version": "1.0.0",
    }

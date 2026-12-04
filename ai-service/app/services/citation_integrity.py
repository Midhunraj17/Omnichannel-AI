from __future__ import annotations

import json
import re

from typing import Any


CITATION_VERSION = "1.0.0"

OPEN_DOCUMENT_TAG = "<retrieved_document>"
CLOSE_DOCUMENT_TAG = "</retrieved_document>"

CITATION_PATTERN = re.compile(
    r"\[SOURCE\s+(\d+)\]",
    re.IGNORECASE,
)

SOURCE_HEADER_PATTERN = re.compile(
    r"(?m)^\[SOURCE\s+(\d+)\]\s*$"
)

TOKEN_PATTERN = re.compile(
    r"[a-zA-Z0-9]+"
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
}


def _normalize_tokens(text: str) -> list[str]:
    tokens = TOKEN_PATTERN.findall(
        text.casefold()
    )

    return [
        token
        for token in tokens
        if len(token) > 1
        and token not in STOP_WORDS
    ]


def _find_document_spans(
    knowledge_context: str,
) -> list[tuple[int, int]]:
    """
    Find retrieved-document spans using a state-based scanner.

    Only the first opening tag encountered outside a document
    starts a document. Additional opening tags inside document
    content are treated as untrusted text and ignored.

    The first closing tag encountered while inside a document
    closes that document.

    This prevents retrieved content from corrupting the
    structural parsing of the surrounding context.
    """

    spans: list[tuple[int, int]] = []

    inside_document = False
    document_start = -1

    offset = 0

    for line in knowledge_context.splitlines(keepends=True):
        tag = line.strip()

        if not inside_document:
            if tag == OPEN_DOCUMENT_TAG:
                inside_document = True
                document_start = offset

        else:
            # Ignore nested opening tags. They are part of
            # untrusted retrieved document content.
            if tag == CLOSE_DOCUMENT_TAG:
                spans.append(
                    (document_start, offset + len(line))
                )

                inside_document = False
                document_start = -1

        offset += len(line)

    return spans


def _is_inside_document(
    position: int,
    document_spans: list[tuple[int, int]],
) -> bool:
    """Return whether a position belongs to document content."""

    return any(
        start < position < end
        for start, end in document_spans
    )


def extract_retrieved_sources(
    knowledge_context: str | None,
) -> dict[int, dict[str, Any]]:
    """
    Extract trusted source headers from the context builder output.

    Headers appearing inside retrieved document content are ignored.

    This prevents retrieved document text from impersonating
    another source identifier.
    """

    if (
        not isinstance(knowledge_context, str)
        or not knowledge_context.strip()
    ):
        return {}

    document_spans = _find_document_spans(
        knowledge_context
    )

    headers = list(
        SOURCE_HEADER_PATTERN.finditer(
            knowledge_context
        )
    )

    valid_headers = [
        match
        for match in headers
        if not _is_inside_document(
            match.start(),
            document_spans,
        )
    ]

    sources: dict[int, dict[str, Any]] = {}

    for index, header in enumerate(valid_headers):

        source_number = int(
            header.group(1)
        )

        section_start = header.end()

        section_end = (
            valid_headers[index + 1].start()
            if index + 1 < len(valid_headers)
            else len(knowledge_context)
        )

        section = knowledge_context[
            section_start:section_end
        ]

        document_start = section.find(
            OPEN_DOCUMENT_TAG
        )

        if document_start < 0:
            continue

        # Find the first closing tag after the opening tag.
        # Nested opening tags are deliberately ignored.
        document_end = section.find(
            CLOSE_DOCUMENT_TAG,
            document_start + len(OPEN_DOCUMENT_TAG),
        )

        if document_end < 0:
            continue

        header_content = section[
            :document_start
        ]

        chunk_match = re.search(
            r"(?m)^Chunk ID:\s*(.*?)\s*$",
            header_content,
        )

        file_match = re.search(
            r"(?m)^File:\s*(.*?)\s*$",
            header_content,
        )

        metadata_match = re.search(
            r"(?m)^Metadata:\s*(\{.*\})\s*$",
            header_content,
        )

        relevance_match = re.search(
            r"(?m)^Relevance score:\s*(.*?)\s*$",
            header_content,
        )

        if not chunk_match:
            continue

        chunk_id = chunk_match.group(1).strip()

        if not chunk_id:
            continue

        file_name = (
            file_match.group(1).strip()
            if file_match
            else None
        )

        metadata = {}

        if metadata_match:
            try:
                parsed = json.loads(
                    metadata_match.group(1)
                )

                if isinstance(parsed, dict):
                    metadata = parsed

            except (
                json.JSONDecodeError,
                TypeError,
            ):
                metadata = {}

        relevance_score = None

        if relevance_match:
            raw_score = relevance_match.group(1)

            try:
                if raw_score != "unavailable":
                    relevance_score = float(
                        raw_score
                    )

            except ValueError:
                relevance_score = None

        source = {
            "source_number": source_number,
            "chunk_id": chunk_id,
            "file_name": file_name,
            "metadata": metadata,
            "title": (
                metadata.get("title")
                or file_name
            ),
            "page": metadata.get("page"),
            "section": metadata.get("section"),
            "url": metadata.get("url"),
            "relevance_score": relevance_score,
        }

        # Duplicate source identifiers are not trusted.
        if source_number in sources:
            continue

        sources[source_number] = source

    return sources


def _split_claims(
    response: str,
) -> list[dict[str, Any]]:
    if not isinstance(response, str):
        return []

    segments = re.split(
        r"(?<=[.!?])\s+|\n+",
        response.strip(),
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

        citation_numbers = [
            int(match.group(1))
            for match in CITATION_PATTERN.finditer(
                cleaned
            )
        ]

        without_citations = CITATION_PATTERN.sub(
            "",
            cleaned,
        ).strip()

        # A citation placed after sentence punctuation
        # belongs to the preceding substantive claim.
        if (
            not _normalize_tokens(without_citations)
            and citation_numbers
        ):

            if claims:
                claims[-1]["citation_numbers"].extend(
                    citation_numbers
                )

            continue

        tokens = _normalize_tokens(
            without_citations
        )

        # Ignore greetings and non-substantive fragments.
        if len(tokens) < 3:
            continue

        claims.append({
            "text": without_citations,
            "citation_numbers": citation_numbers,
        })

    return claims


def validate_answer_citations(
    *,
    response: str,
    knowledge_context: str | None,
    knowledge_base_enabled: bool,
) -> dict[str, Any]:
    """
    Validate source references in a generated response.

    Every substantive claim must contain at least one
    citation referencing a source in the retrieved context.

    This verifies citation integrity and source traceability.
    It does not establish semantic entailment.
    """

    if not isinstance(response, str):
        response = ""

    if not knowledge_base_enabled:

        return {
            "verified": True,
            "status": "not_required",
            "method": "disabled",
            "citation_version": CITATION_VERSION,
            "claim_count": 0,
            "cited_claim_count": 0,
            "uncited_claim_count": 0,
            "invalid_citation_count": 0,
            "missing_citation_claim_indices": [],
            "invalid_citations": [],
            "citation_count": 0,
            "sources_available": 0,
            "referenced_source_count": 0,
            "citation_coverage_ratio": 1.0,
            "citations": [],
        }

    sources = extract_retrieved_sources(
        knowledge_context
    )

    claims = _split_claims(
        response
    )

    if not claims:

        return {
            "verified": True,
            "status": "no_claims",
            "method": "source_reference_validation",
            "citation_version": CITATION_VERSION,
            "claim_count": 0,
            "cited_claim_count": 0,
            "uncited_claim_count": 0,
            "invalid_citation_count": 0,
            "missing_citation_claim_indices": [],
            "invalid_citations": [],
            "citation_count": 0,
            "sources_available": len(sources),
            "referenced_source_count": 0,
            "citation_coverage_ratio": 1.0,
            "citations": [],
        }

    missing_indices = []

    invalid_citations = []

    referenced_source_numbers = set()

    citation_count = 0

    cited_claim_count = 0

    for index, claim in enumerate(
        claims,
        start=1,
    ):

        citation_numbers = claim[
            "citation_numbers"
        ]

        citation_count += len(
            citation_numbers
        )

        if not citation_numbers:
            missing_indices.append(index)
            continue

        claim_has_valid_citation = False

        claim_has_invalid_citation = False

        for source_number in citation_numbers:

            if source_number not in sources:

                invalid_citations.append({
                    "claim_index": index,
                    "source_number": source_number,
                })

                claim_has_invalid_citation = True
                continue

            claim_has_valid_citation = True

            referenced_source_numbers.add(
                source_number
            )

        if (
            claim_has_valid_citation
            and not claim_has_invalid_citation
        ):
            cited_claim_count += 1

    invalid_count = len(
        invalid_citations
    )

    uncited_count = len(
        missing_indices
    )

    verified = (
        uncited_count == 0
        and invalid_count == 0
        and bool(sources)
    )

    referenced_sources = [
        sources[source_number]
        for source_number in sorted(
            referenced_source_numbers
        )
    ]

    return {
        "verified": verified,
        "status": (
            "verified"
            if verified
            else "abstained"
        ),
        "method": "source_reference_validation",
        "citation_version": CITATION_VERSION,
        "claim_count": len(claims),
        "cited_claim_count": cited_claim_count,
        "uncited_claim_count": uncited_count,
        "invalid_citation_count": invalid_count,
        "missing_citation_claim_indices": missing_indices,
        "invalid_citations": invalid_citations,
        "citation_count": citation_count,
        "sources_available": len(sources),
        "referenced_source_count": len(
            referenced_sources
        ),
        "citation_coverage_ratio": round(
            cited_claim_count / len(claims),
            4,
        ),
        "citations": referenced_sources,
    }

from __future__ import annotations

import logging
import math

from typing import Any

from app.core.config import settings
from app.services.cohere_client import cohere_client


logger = logging.getLogger(__name__)

MAX_QUERY_LENGTH = 5000
MAX_DOCUMENTS = 20
MAX_DOCUMENT_LENGTH = 4000
DEFAULT_TOP_N = 8
MIN_RELEVANCE_SCORE = 0.0

CONFIDENCE_CALIBRATION_VERSION = "1.0.0"


class RerankingError(Exception):
    """Base exception for document reranking."""


class RerankingValidationError(RerankingError):
    """Raised when reranking input is invalid."""


class RerankingProviderError(RerankingError):
    """Raised when the Cohere reranking provider fails."""


def _validate_query(query: str) -> str:
    if not isinstance(query, str):
        raise RerankingValidationError(
            "Query must be a string."
        )

    query = query.strip()

    if not query:
        raise RerankingValidationError(
            "Query cannot be empty."
        )

    if len(query) > MAX_QUERY_LENGTH:
        raise RerankingValidationError(
            "Query exceeds the maximum permitted length."
        )

    return query


def _validate_documents(
    documents: list[dict[str, Any]]
) -> list[dict[str, Any]]:

    if not isinstance(documents, list):
        raise RerankingValidationError(
            "Documents must be a list."
        )

    if len(documents) > MAX_DOCUMENTS:
        raise RerankingValidationError(
            f"A maximum of {MAX_DOCUMENTS} documents is permitted."
        )

    normalized = []
    seen_ids = set()

    for index, item in enumerate(documents):

        if not isinstance(item, dict):
            raise RerankingValidationError(
                f"Document at index {index} must be an object."
            )

        chunk_id = item.get("chunk_id")
        content = item.get("content")

        if not isinstance(chunk_id, str) or not chunk_id.strip():
            raise RerankingValidationError(
                f"Document at index {index} has an invalid chunk_id."
            )

        if chunk_id in seen_ids:
            raise RerankingValidationError(
                "Duplicate chunk IDs are not permitted."
            )

        if not isinstance(content, str) or not content.strip():
            raise RerankingValidationError(
                f"Document at index {index} has empty content."
            )

        if len(content) > MAX_DOCUMENT_LENGTH:
            raise RerankingValidationError(
                f"Document at index {index} exceeds the maximum length."
            )

        seen_ids.add(chunk_id)

        normalized.append({
            **item,
            "chunk_id": chunk_id,
            "content": content.strip(),
        })

    return normalized


def classify_relevance(score: float) -> str:
    """
    Classify a Cohere relevance score into a descriptive band.

    These thresholds are heuristic labels, not statistically
    calibrated relevance probabilities.
    """

    if (
        not isinstance(score, (int, float))
        or isinstance(score, bool)
        or not math.isfinite(score)
        or not 0.0 <= score <= 1.0
    ):
        raise RerankingValidationError(
            "Relevance score must be between 0 and 1."
        )

    if score >= 0.75:
        return "high"

    if score >= 0.50:
        return "moderate"

    if score >= 0.25:
        return "low"

    return "very_low"


def summarize_retrieval_confidence(
    documents: list[dict[str, Any]],
    candidate_count: int | None = None,
) -> dict[str, Any]:
    """
    Produce a heuristic confidence summary from reranked results.

    Confidence uses:
    - The highest Cohere relevance score.
    - The margin between the highest and second-highest scores.
    - The number of accepted results.

    This is NOT a statistically calibrated probability.
    """

    if not isinstance(documents, list):
        raise RerankingValidationError(
            "Documents must be a list."
        )

    if candidate_count is None:
        candidate_count = len(documents)

    if (
        not isinstance(candidate_count, int)
        or isinstance(candidate_count, bool)
        or candidate_count < len(documents)
    ):
        raise RerankingValidationError(
            "candidate_count must be an integer greater than or equal to the result count."
        )

    if not documents:
        return {
            "status": "no_match",
            "confidence_level": "none",
            "relevance_band": "none",
            "top_relevance_score": None,
            "runner_up_relevance_score": None,
            "score_margin": None,
            "candidate_count": candidate_count,
            "accepted_result_count": 0,
            "strong_match": False,
            "calibration_version": CONFIDENCE_CALIBRATION_VERSION,
            "interpretation": (
                "No reranked documents were accepted. "
                "No retrieval confidence can be established."
            ),
        }

    scores = []

    for index, document in enumerate(documents):

        if not isinstance(document, dict):
            raise RerankingValidationError(
                f"Document at index {index} must be an object."
            )

        score = document.get("rerank_score")

        if (
            not isinstance(score, (int, float))
            or isinstance(score, bool)
            or not math.isfinite(score)
            or not 0.0 <= score <= 1.0
        ):
            raise RerankingValidationError(
                f"Document at index {index} has an invalid rerank_score."
            )

        scores.append(float(score))

    scores.sort(reverse=True)

    top_score = scores[0]

    runner_up_score = (
        scores[1] if len(scores) > 1 else None
    )

    score_margin = (
        round(top_score - runner_up_score, 6)
        if runner_up_score is not None
        else None
    )

    relevance_band = classify_relevance(top_score)

    # High confidence requires a strong top result and
    # sufficient separation from the runner-up.
    if (
        top_score >= 0.85
        and (
            runner_up_score is None
            or score_margin >= 0.10
        )
    ):
        confidence_level = "high"

    elif (
        top_score >= 0.65
        and (
            runner_up_score is None
            or score_margin >= 0.05
        )
    ):
        confidence_level = "moderate"

    elif top_score >= 0.30:
        confidence_level = "low"

    else:
        confidence_level = "very_low"

    return {
        "status": "matched",
        "confidence_level": confidence_level,
        "relevance_band": relevance_band,
        "top_relevance_score": round(top_score, 6),
        "runner_up_relevance_score": (
            round(runner_up_score, 6)
            if runner_up_score is not None
            else None
        ),
        "score_margin": score_margin,
        "candidate_count": candidate_count,
        "accepted_result_count": len(documents),
        "strong_match": (
            confidence_level == "high"
        ),
        "calibration_version": CONFIDENCE_CALIBRATION_VERSION,
        "interpretation": (
            "Confidence is a heuristic assessment based on Cohere "
            "reranking scores and score separation. It is not a "
            "statistically calibrated probability."
        ),
    }


def rerank_documents(
    query: str,
    documents: list[dict[str, Any]],
    top_n: int = DEFAULT_TOP_N,
    min_relevance_score: float = MIN_RELEVANCE_SCORE,
) -> list[dict[str, Any]]:

    """
    Rerank hybrid-retrieval candidates using Cohere.

    Original retrieval metadata is retained.
    Cohere relevance scores and descriptive relevance bands
    are attached to every accepted result.
    """

    normalized_query = _validate_query(query)

    normalized_documents = _validate_documents(
        documents
    )

    if not normalized_documents:
        return []

    if (
        not isinstance(top_n, int)
        or isinstance(top_n, bool)
        or top_n < 1
        or top_n > MAX_DOCUMENTS
    ):
        raise RerankingValidationError(
            f"top_n must be between 1 and {MAX_DOCUMENTS}."
        )

    if (
        not isinstance(min_relevance_score, (int, float))
        or isinstance(min_relevance_score, bool)
        or not math.isfinite(min_relevance_score)
        or not 0.0 <= min_relevance_score <= 1.0
    ):
        raise RerankingValidationError(
            "min_relevance_score must be between 0 and 1."
        )

    document_texts = [
        document["content"]
        for document in normalized_documents
    ]

    try:
        response = cohere_client.rerank(
            model=settings.COHERE_RERANK_MODEL,
            query=normalized_query,
            documents=document_texts,
            top_n=min(top_n, len(normalized_documents)),
        )

    except Exception as error:
        logger.error(
            "Cohere reranking failed: %s",
            type(error).__name__,
        )

        raise RerankingProviderError(
            "The document reranking provider is unavailable."
        ) from error

    try:
        provider_results = response.results

    except AttributeError as error:
        raise RerankingProviderError(
            "Invalid reranking provider response."
        ) from error

    results = []
    seen_indices = set()

    for item in provider_results:

        try:
            index = int(item.index)
            score = float(item.relevance_score)

        except (
            AttributeError,
            TypeError,
            ValueError,
        ) as error:
            raise RerankingProviderError(
                "Malformed reranking result."
            ) from error

        if (
            index < 0
            or index >= len(normalized_documents)
            or index in seen_indices
        ):
            raise RerankingProviderError(
                "Reranking provider returned an invalid document index."
            )

        if (
            not math.isfinite(score)
            or not 0.0 <= score <= 1.0
        ):
            raise RerankingProviderError(
                "Reranking provider returned an invalid relevance score."
            )

        seen_indices.add(index)

        if score < min_relevance_score:
            continue

        original_document = normalized_documents[index]

        results.append({
            **original_document,
            "rerank_score": score,
            "rerank_rank": len(results) + 1,
            "relevance_band": classify_relevance(score),
            "relevance_calibration_version": (
                CONFIDENCE_CALIBRATION_VERSION
            ),
            "reranking_model": settings.COHERE_RERANK_MODEL,
        })

    return results
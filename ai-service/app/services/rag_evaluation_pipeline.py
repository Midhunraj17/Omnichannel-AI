"""Integration adapter between orchestration output and RAG evaluation."""

from __future__ import annotations

from typing import Any

from app.services.citation_integrity import (
    extract_retrieved_sources,
)

from app.services.rag_evaluation import (
    DEFAULT_TOP_K,
    EvaluationError,
    evaluate_case,
)


def _read_value(
    value: Any,
    key: str,
    default: Any = None,
) -> Any:

    if isinstance(value, dict):
        return value.get(key, default)

    return getattr(
        value,
        key,
        default,
    )


def evaluate_orchestration_output(
    expected_case: dict[str, Any],
    orchestration_response: Any,
    knowledge_context: str | None,
    *,
    k: int = DEFAULT_TOP_K,
    thresholds: dict[str, float] | None = None,
) -> dict[str, Any]:
    """
    Evaluate an actual orchestration response against a golden case.

    Retrieved source IDs are extracted from the actual structured
    knowledge context.

    Cited source IDs are extracted from actual orchestration
    response citation metadata.

    Citation coverage is enforced only for generated answers.
    Abstained responses must not contain invalid citations, but
    do not require citation coverage.
    """

    if not isinstance(expected_case, dict):

        raise EvaluationError(
            "expected_case must be a dictionary."
        )

    if not isinstance(
        expected_case.get("expected_relevant_source_ids"),
        list,
    ):

        raise EvaluationError(
            "expected_relevant_source_ids must be a list."
        )

    if not isinstance(
        expected_case.get("expected_answer_facts"),
        list,
    ):

        raise EvaluationError(
            "expected_answer_facts must be a list."
        )

    sources = extract_retrieved_sources(
        knowledge_context
    )

    retrieved_source_ids = [
        source["chunk_id"]
        for source in sources.values()
    ]

    citations = _read_value(
        orchestration_response,
        "citations",
        [],
    )

    if not isinstance(citations, list):

        raise EvaluationError(
            "Orchestration citations must be a list."
        )

    cited_source_ids = []

    for citation in citations:

        chunk_id = _read_value(
            citation,
            "chunk_id",
        )

        if isinstance(chunk_id, str) and chunk_id.strip():

            cited_source_ids.append(
                chunk_id.strip()
            )

    response_text = _read_value(
        orchestration_response,
        "response",
    )

    if (
        not isinstance(response_text, str)
        or not response_text.strip()
    ):

        raise EvaluationError(
            "Orchestration response must contain a non-empty answer."
        )

    actual_status = _read_value(
        orchestration_response,
        "status",
    )

    if (
        not isinstance(actual_status, str)
        or not actual_status.strip()
    ):

        raise EvaluationError(
            "Orchestration response must contain a valid status."
        )

    actual_abstained = (
        actual_status == "response_abstained"
    )

    evaluation_case = {
        "case_id": expected_case.get("case_id"),
        "query": expected_case.get("query"),
        "expected_relevant_source_ids": (
            expected_case["expected_relevant_source_ids"]
        ),
        "retrieved_source_ids": retrieved_source_ids,
        "answer": response_text,
        "expected_answer_facts": (
            expected_case["expected_answer_facts"]
        ),
        "cited_source_ids": cited_source_ids,
        "should_abstain": expected_case.get(
            "should_abstain",
            False,
        ),
        "actual_abstained": actual_abstained,
        "expected_status": expected_case.get(
            "expected_status"
        ),
        "actual_status": actual_status,
    }

    result = evaluate_case(
        evaluation_case,
        k=k,
        thresholds=thresholds,
    )

    # An abstained response makes no grounded factual claims.
    # Therefore, citation coverage is not applicable.
    #
    # Citation validity is still enforced. Any citation that
    # references a source outside the retrieved context remains
    # invalid and causes the evaluation to fail.

    if actual_abstained:

        result["checks"]["citations"] = (
            result["citations"]["valid"]
        )

        result["citations"]["coverage_applicable"] = False

    else:

        result["citations"]["coverage_applicable"] = True

    # Recalculate the final case result after applying
    # the response-type-specific citation rule.

    result["passed"] = all(
        result["checks"].values()
    )

    result["pipeline_metadata"] = {
        "retrieved_source_count": len(
            retrieved_source_ids
        ),
        "cited_source_count": len(
            cited_source_ids
        ),
        "actual_status": actual_status,
        "actual_abstained": actual_abstained,
        "citation_coverage_applicable": not actual_abstained,
    }

    return result
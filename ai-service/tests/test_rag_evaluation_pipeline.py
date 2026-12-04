"""Integration tests for the RAG evaluation adapter."""

from types import SimpleNamespace

import pytest

from app.services.citation_integrity import (
    validate_answer_citations,
)

from app.services.grounded_answer_verifier import (
    ABSTENTION_MESSAGE,
    verify_grounded_answer,
)

from app.services.rag_evaluation_pipeline import (
    evaluate_orchestration_output,
)


def make_context(*documents):

    blocks = []

    for index, document in enumerate(
        documents,
        start=1,
    ):

        blocks.append(
            f"[SOURCE {index}]\n"
            f"Chunk ID: chunk-{index}\n"
            f"File: document-{index}.pdf\n"
            f"Metadata: {{\"title\": \"Document {index}\"}}\n"
            "Relevance score: 0.9500\n"
            "<retrieved_document>\n"
            f"{document}\n"
            "</retrieved_document>"
        )

    return "\n\n".join(blocks)


def make_pipeline_response(
    answer,
    context,
    *,
    knowledge_base_enabled=True,
):

    grounding = verify_grounded_answer(
        response=answer,
        knowledge_context=context,
        knowledge_base_enabled=knowledge_base_enabled,
    )

    citation = validate_answer_citations(
        response=answer,
        knowledge_context=context,
        knowledge_base_enabled=knowledge_base_enabled,
    )

    rejected = (
        not grounding["verified"]
        or not citation["verified"]
    )

    final_answer = (
        ABSTENTION_MESSAGE
        if rejected
        else answer
    )

    return SimpleNamespace(
        response=final_answer,
        status=(
            "response_abstained"
            if rejected
            else "response_generated"
        ),
        grounding_verification=grounding,
        citation_integrity=citation,
        citations=citation["citations"],
    )


def make_expected_case(
    *,
    expected_sources,
    expected_facts,
    should_abstain=False,
    expected_status="response_generated",
):

    return {
        "case_id": "PIPELINE-001",
        "query": "What is the refund period?",
        "expected_relevant_source_ids": expected_sources,
        "expected_answer_facts": expected_facts,
        "should_abstain": should_abstain,
        "expected_status": expected_status,
    }


def test_pipeline_adapter_evaluates_grounded_response():

    context = make_context(
        "Refunds are available within seven days of purchase."
    )

    answer = (
        "Refunds are available within seven days "
        "[SOURCE 1]."
    )

    response = make_pipeline_response(
        answer,
        context,
    )

    case = make_expected_case(
        expected_sources=["chunk-1"],
        expected_facts=[
            "refunds are available within seven days",
        ],
    )

    result = evaluate_orchestration_output(
        case,
        response,
        context,
    )

    assert result["passed"] is True

    assert result["checks"]["retrieval"] is True

    assert result["checks"]["answer_facts"] is True

    assert result["checks"]["citations"] is True

    assert result["pipeline_metadata"]["retrieved_source_count"] == 1

    assert result["pipeline_metadata"]["cited_source_count"] == 1


def test_pipeline_adapter_detects_grounding_abstention():

    context = make_context(
        "Refunds are available within seven days."
    )

    unsupported_answer = (
        "Customers receive a guaranteed refund "
        "within forty five days [SOURCE 1]."
    )

    response = make_pipeline_response(
        unsupported_answer,
        context,
    )

    assert response.status == "response_abstained"

    case = make_expected_case(
        expected_sources=["chunk-1"],
        expected_facts=[],
        should_abstain=True,
        expected_status="response_abstained",
    )

    result = evaluate_orchestration_output(
        case,
        response,
        context,
    )

    assert result["passed"] is True

    assert result["checks"]["abstention"] is True

    assert result["checks"]["status"] is True


def test_pipeline_adapter_detects_fabricated_citation():

    context = make_context(
        "Refunds are available within seven days."
    )

    answer = (
        "Refunds are available within seven days "
        "[SOURCE 99]."
    )

    response = make_pipeline_response(
        answer,
        context,
    )

    assert response.status == "response_abstained"

    case = make_expected_case(
        expected_sources=["chunk-1"],
        expected_facts=[],
        should_abstain=True,
        expected_status="response_abstained",
    )

    result = evaluate_orchestration_output(
        case,
        response,
        context,
    )

    assert result["passed"] is True

    assert result["checks"]["abstention"] is True


def test_pipeline_adapter_detects_missing_citation():

    context = make_context(
        "Refunds are available within seven days."
    )

    answer = (
        "Refunds are available within seven days."
    )

    response = make_pipeline_response(
        answer,
        context,
    )

    assert response.status == "response_abstained"

    case = make_expected_case(
        expected_sources=["chunk-1"],
        expected_facts=[],
        should_abstain=True,
        expected_status="response_abstained",
    )

    result = evaluate_orchestration_output(
        case,
        response,
        context,
    )

    assert result["passed"] is True


def test_pipeline_adapter_handles_multiple_retrieved_documents():

    context = make_context(
        "Customers can request a refund.",
        "Refund requests must be submitted within seven days.",
    )

    answer = (
        "Customers can request a refund within seven days "
        "[SOURCE 1] [SOURCE 2]."
    )

    response = make_pipeline_response(
        answer,
        context,
    )

    case = make_expected_case(
        expected_sources=[
            "chunk-1",
            "chunk-2",
        ],
        expected_facts=[
            "customers can request a refund",
            "refund within seven days",
        ],
    )

    result = evaluate_orchestration_output(
        case,
        response,
        context,
    )

    assert result["passed"] is True

    assert result["pipeline_metadata"]["retrieved_source_count"] == 2

    assert result["pipeline_metadata"]["cited_source_count"] == 2


def test_pipeline_adapter_rejects_missing_response():

    case = make_expected_case(
        expected_sources=[],
        expected_facts=[],
    )

    response = SimpleNamespace(
        response=None,
        status="generation_failed",
        citations=[],
    )

    with pytest.raises(ValueError):

        evaluate_orchestration_output(
            case,
            response,
            None,
        )


def test_pipeline_adapter_rejects_missing_status():

    case = make_expected_case(
        expected_sources=[],
        expected_facts=[],
    )

    response = SimpleNamespace(
        response="Hello",
        citations=[],
    )

    with pytest.raises(ValueError):

        evaluate_orchestration_output(
            case,
            response,
            None,
        )
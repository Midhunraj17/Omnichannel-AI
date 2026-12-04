"""Tests for Phase 6.12 deterministic RAG evaluation."""

import pytest

from app.services.rag_evaluation import (
    EvaluationError,
    evaluate_answer_facts,
    evaluate_case,
    evaluate_citations,
    evaluate_dataset,
    evaluate_retrieval,
)


def test_perfect_retrieval_metrics():

    result = evaluate_retrieval(
        expected_relevant_source_ids=[
            "doc-1",
            "doc-2",
        ],
        retrieved_source_ids=[
            "doc-1",
            "doc-2",
            "doc-3",
        ],
        k=3,
    )

    assert result["applicable"] is True

    assert result["precision_at_k"] == pytest.approx(
        2 / 3
    )

    assert result["recall_at_k"] == 1.0

    assert result["mrr"] == 1.0

    assert result["ndcg_at_k"] == 1.0


def test_retrieval_with_no_relevant_results():

    result = evaluate_retrieval(
        expected_relevant_source_ids=[
            "doc-1",
        ],
        retrieved_source_ids=[
            "doc-2",
            "doc-3",
        ],
        k=2,
    )

    assert result["precision_at_k"] == 0.0

    assert result["recall_at_k"] == 0.0

    assert result["mrr"] == 0.0

    assert result["ndcg_at_k"] == 0.0


def test_retrieval_metrics_handle_empty_expected_sources():

    result = evaluate_retrieval(
        expected_relevant_source_ids=[],
        retrieved_source_ids=[],
        k=5,
    )

    assert result["applicable"] is False

    assert result["precision_at_k"] is None

    assert result["recall_at_k"] is None


def test_duplicate_retrieved_sources_are_not_double_counted():

    result = evaluate_retrieval(
        expected_relevant_source_ids=[
            "doc-1",
        ],
        retrieved_source_ids=[
            "doc-1",
            "doc-1",
            "doc-2",
        ],
        k=2,
    )

    assert result["retrieved_count"] == 2

    assert result["relevant_retrieved"] == 1

    assert result["recall_at_k"] == 1.0


def test_mrr_respects_first_relevant_rank():

    result = evaluate_retrieval(
        expected_relevant_source_ids=[
            "doc-1",
        ],
        retrieved_source_ids=[
            "doc-2",
            "doc-3",
            "doc-1",
        ],
        k=5,
    )

    assert result["mrr"] == pytest.approx(
        1 / 3
    )


def test_ndcg_rewards_relevant_documents_at_higher_ranks():

    first = evaluate_retrieval(
        expected_relevant_source_ids=[
            "doc-1",
        ],
        retrieved_source_ids=[
            "doc-1",
            "doc-2",
        ],
        k=2,
    )

    second = evaluate_retrieval(
        expected_relevant_source_ids=[
            "doc-1",
        ],
        retrieved_source_ids=[
            "doc-2",
            "doc-1",
        ],
        k=2,
    )

    assert first["ndcg_at_k"] > second["ndcg_at_k"]


def test_answer_fact_coverage_is_perfect():

    result = evaluate_answer_facts(
        answer=(
            "Customers can request a refund within seven days."
        ),
        expected_facts=[
            "refund within seven days",
        ],
    )

    assert result["coverage"] == 1.0

    assert result["matched_fact_count"] == 1

    assert result["missing_facts"] == []


def test_answer_fact_coverage_detects_missing_facts():

    result = evaluate_answer_facts(
        answer=(
            "Customers can request a refund."
        ),
        expected_facts=[
            "request a refund",
            "refund within seven days",
        ],
    )

    assert result["coverage"] == 0.5

    assert result["matched_fact_count"] == 1

    assert len(result["missing_facts"]) == 1


def test_answer_fact_coverage_is_case_insensitive():

    result = evaluate_answer_facts(
        answer="REFUNDS ARE AVAILABLE WITHIN SEVEN DAYS.",
        expected_facts=[
            "refunds are available within seven days",
        ],
    )

    assert result["coverage"] == 1.0


def test_empty_expected_facts_are_not_applicable():

    result = evaluate_answer_facts(
        answer="Hello. How can I help?",
        expected_facts=[],
    )

    assert result["applicable"] is False

    assert result["coverage"] == 1.0


def test_valid_citations():

    result = evaluate_citations(
        expected_relevant_source_ids=[
            "doc-1",
            "doc-2",
        ],
        retrieved_source_ids=[
            "doc-1",
            "doc-2",
        ],
        cited_source_ids=[
            "doc-1",
            "doc-2",
        ],
    )

    assert result["valid"] is True

    assert result["citation_precision"] == 1.0

    assert result["citation_coverage"] == 1.0


def test_fabricated_citation_is_rejected():

    result = evaluate_citations(
        expected_relevant_source_ids=[
            "doc-1",
        ],
        retrieved_source_ids=[
            "doc-1",
        ],
        cited_source_ids=[
            "doc-1",
            "fake-doc-99",
        ],
    )

    assert result["valid"] is False

    assert result["invalid_source_ids"] == [
        "fake-doc-99",
    ]

    assert result["citation_precision"] == 0.5


def test_missing_relevant_citation_reduces_coverage():

    result = evaluate_citations(
        expected_relevant_source_ids=[
            "doc-1",
            "doc-2",
        ],
        retrieved_source_ids=[
            "doc-1",
            "doc-2",
        ],
        cited_source_ids=[
            "doc-1",
        ],
    )

    assert result["citation_coverage"] == 0.5


def test_case_passes_with_correct_results():

    case = {
        "case_id": "TEST-001",
        "query": "What is the refund period?",
        "expected_relevant_source_ids": [
            "refund-policy",
        ],
        "retrieved_source_ids": [
            "refund-policy",
        ],
        "answer": "Refunds are available within seven days.",
        "expected_answer_facts": [
            "refunds are available within seven days",
        ],
        "cited_source_ids": [
            "refund-policy",
        ],
        "should_abstain": False,
        "actual_abstained": False,
        "expected_status": "response_generated",
        "actual_status": "response_generated",
    }

    result = evaluate_case(
        case
    )

    assert result["passed"] is True

    assert all(
        result["checks"].values()
    )


def test_case_fails_when_retrieval_recall_is_low():

    case = {
        "case_id": "TEST-002",
        "query": "What is the refund period?",
        "expected_relevant_source_ids": [
            "refund-policy",
        ],
        "retrieved_source_ids": [
            "unrelated-document",
        ],
        "answer": "Refunds are available within seven days.",
        "expected_answer_facts": [
            "refunds are available within seven days",
        ],
        "cited_source_ids": [],
        "should_abstain": False,
        "actual_abstained": False,
    }

    result = evaluate_case(
        case
    )

    assert result["passed"] is False

    assert result["checks"]["retrieval"] is False


def test_case_fails_when_abstention_is_incorrect():

    case = {
        "case_id": "TEST-003",
        "query": "What is my refund status?",
        "expected_relevant_source_ids": [],
        "retrieved_source_ids": [],
        "answer": "Your refund has been completed.",
        "expected_answer_facts": [],
        "cited_source_ids": [],
        "should_abstain": True,
        "actual_abstained": False,
    }

    result = evaluate_case(
        case
    )

    assert result["passed"] is False

    assert result["checks"]["abstention"] is False


def test_dataset_aggregation():

    cases = [
        {
            "case_id": "A",
            "query": "Refund period?",
            "expected_relevant_source_ids": ["doc-1"],
            "retrieved_source_ids": ["doc-1"],
            "answer": "Refunds are available within seven days.",
            "expected_answer_facts": [
                "refunds are available within seven days",
            ],
            "cited_source_ids": ["doc-1"],
            "should_abstain": False,
            "actual_abstained": False,
        },
        {
            "case_id": "B",
            "query": "Warranty period?",
            "expected_relevant_source_ids": ["doc-2"],
            "retrieved_source_ids": ["doc-2"],
            "answer": "Warranty lasts for two years.",
            "expected_answer_facts": [
                "warranty lasts for two years",
            ],
            "cited_source_ids": ["doc-2"],
            "should_abstain": False,
            "actual_abstained": False,
        },
    ]

    result = evaluate_dataset(
        cases
    )

    assert result["success"] is True

    assert result["passed"] is True

    assert result["aggregate"]["case_count"] == 2

    assert result["aggregate"]["passed_cases"] == 2

    assert result["aggregate"]["pass_rate"] == 1.0

    assert result["aggregate"]["recall_at_k"] == 1.0


def test_duplicate_case_ids_are_rejected():

    case = {
        "case_id": "DUPLICATE",
        "query": "Test query",
        "expected_relevant_source_ids": [],
        "retrieved_source_ids": [],
        "answer": "Hello.",
        "expected_answer_facts": [],
        "cited_source_ids": [],
        "should_abstain": False,
        "actual_abstained": False,
    }

    with pytest.raises(EvaluationError):

        evaluate_dataset([
            case,
            case,
        ])


def test_invalid_k_is_rejected():

    with pytest.raises(EvaluationError):

        evaluate_retrieval(
            ["doc-1"],
            ["doc-1"],
            k=0,
        )


def test_invalid_threshold_is_rejected():

    case = {
        "case_id": "INVALID-THRESHOLD",
        "query": "Test query",
        "expected_relevant_source_ids": [],
        "retrieved_source_ids": [],
        "answer": "Hello.",
        "expected_answer_facts": [],
        "cited_source_ids": [],
        "should_abstain": False,
        "actual_abstained": False,
    }

    with pytest.raises(EvaluationError):

        evaluate_case(
            case,
            thresholds={
                "minimum_recall_at_k": 1.5,
            },
        )


def test_invalid_case_boolean_is_rejected():

    case = {
        "case_id": "INVALID-BOOLEAN",
        "query": "Test query",
        "expected_relevant_source_ids": [],
        "retrieved_source_ids": [],
        "answer": "Hello.",
        "expected_answer_facts": [],
        "cited_source_ids": [],
        "should_abstain": "false",
        "actual_abstained": False,
    }

    with pytest.raises(EvaluationError):

        evaluate_case(
            case
        )
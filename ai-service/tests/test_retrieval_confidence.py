import pytest

from app.services.reranking_service import (
    RerankingValidationError,
    classify_relevance,
    summarize_retrieval_confidence,
)


def make_document(score):
    return {
        "chunk_id": f"chunk-{score}",
        "content": "Example retrieved document.",
        "rerank_score": score,
    }


@pytest.mark.parametrize(
    "score, expected",
    [
        (0.90, "high"),
        (0.75, "high"),
        (0.74, "moderate"),
        (0.50, "moderate"),
        (0.49, "low"),
        (0.25, "low"),
        (0.24, "very_low"),
        (0.00, "very_low"),
    ],
)
def test_relevance_band_boundaries(score, expected):
    assert classify_relevance(score) == expected


def test_single_strong_result_has_high_confidence():

    result = summarize_retrieval_confidence(
        documents=[
            make_document(0.91)
        ],
        candidate_count=5,
    )

    assert result["status"] == "matched"
    assert result["confidence_level"] == "high"
    assert result["relevance_band"] == "high"
    assert result["strong_match"] is True
    assert result["accepted_result_count"] == 1


def test_close_top_scores_reduce_confidence_due_to_small_margin():

    result = summarize_retrieval_confidence(
        documents=[
            make_document(0.91),
            make_document(0.88),
        ],
        candidate_count=5,
    )

    assert result["score_margin"] == 0.03
    assert result["confidence_level"] == "low"


def test_separated_top_scores_can_have_high_confidence():

    result = summarize_retrieval_confidence(
        documents=[
            make_document(0.95),
            make_document(0.80),
        ],
        candidate_count=5,
    )

    assert result["score_margin"] == 0.15
    assert result["confidence_level"] == "high"


def test_moderate_confidence_requires_score_and_margin():

    result = summarize_retrieval_confidence(
        documents=[
            make_document(0.75),
            make_document(0.68),
        ],
        candidate_count=5,
    )

    assert result["confidence_level"] == "moderate"


def test_weak_scores_produce_very_low_confidence():

    result = summarize_retrieval_confidence(
        documents=[
            make_document(0.20),
            make_document(0.10),
        ],
        candidate_count=5,
    )

    assert result["confidence_level"] == "very_low"


def test_empty_results_return_no_match():

    result = summarize_retrieval_confidence(
        documents=[],
        candidate_count=4,
    )

    assert result["status"] == "no_match"
    assert result["confidence_level"] == "none"
    assert result["relevance_band"] == "none"
    assert result["top_relevance_score"] is None
    assert result["accepted_result_count"] == 0


def test_confidence_interpretation_does_not_claim_probability():

    result = summarize_retrieval_confidence(
        documents=[
            make_document(0.90)
        ],
        candidate_count=1,
    )

    assert "not a" in result["interpretation"].lower()
    assert "probability" in result["interpretation"].lower()


@pytest.mark.parametrize(
    "score",
    [
        -0.1,
        1.1,
        float("nan"),
        float("inf"),
        float("-inf"),
        True,
        "0.9",
    ],
)
def test_invalid_relevance_scores_are_rejected(score):

    with pytest.raises(RerankingValidationError):
        classify_relevance(score)


def test_invalid_document_score_is_rejected():

    with pytest.raises(RerankingValidationError):

        summarize_retrieval_confidence(
            documents=[
                make_document(1.5)
            ],
            candidate_count=1,
        )


def test_candidate_count_cannot_be_less_than_result_count():

    with pytest.raises(RerankingValidationError):

        summarize_retrieval_confidence(
            documents=[
                make_document(0.90),
                make_document(0.80),
            ],
            candidate_count=1,
        )


def test_boolean_candidate_count_is_rejected():

    with pytest.raises(RerankingValidationError):

        summarize_retrieval_confidence(
            documents=[],
            candidate_count=True,
        )
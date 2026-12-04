import pytest

from app.services.grounded_answer_verifier import (
    ABSTENTION_MESSAGE,
    verify_grounded_answer,
)


def make_context(*documents):

    blocks = []

    for document in documents:

        blocks.append(
            "<retrieved_document>\n"
            f"{document}\n"
            "</retrieved_document>"
        )

    return "\n\n".join(blocks)


def test_supported_answer_is_verified():

    context = make_context(
        "Refunds are available within seven days "
        "of the purchase date."
    )

    result = verify_grounded_answer(
        response=(
            "Refunds are available within seven days "
            "of the purchase."
        ),
        knowledge_context=context,
        knowledge_base_enabled=True,
    )

    assert result["verified"] is True
    assert result["abstained"] is False
    assert result["status"] == "verified"
    assert result["claim_count"] == 1
    assert result["supported_claim_count"] == 1
    assert result["unsupported_claim_count"] == 0


def test_unsupported_answer_is_rejected():

    context = make_context(
        "Refunds are available within seven days "
        "of the purchase date."
    )

    result = verify_grounded_answer(
        response=(
            "Customers receive a full refund "
            "within forty five days."
        ),
        knowledge_context=context,
        knowledge_base_enabled=True,
    )

    assert result["verified"] is False
    assert result["abstained"] is True
    assert result["status"] == "abstained"
    assert result["unsupported_claim_count"] == 1


def test_mixed_supported_and_unsupported_claims_are_rejected():

    context = make_context(
        "Refunds are available within seven days "
        "of the purchase date."
    )

    result = verify_grounded_answer(
        response=(
            "Refunds are available within seven days. "
            "Customers receive an additional discount "
            "of twenty percent."
        ),
        knowledge_context=context,
        knowledge_base_enabled=True,
    )

    assert result["claim_count"] == 2
    assert result["supported_claim_count"] == 1
    assert result["unsupported_claim_count"] == 1
    assert result["abstained"] is True


def test_empty_knowledge_context_causes_abstention_for_factual_claim():

    result = verify_grounded_answer(
        response=(
            "The subscription costs fifty dollars "
            "per month."
        ),
        knowledge_context=None,
        knowledge_base_enabled=True,
    )

    assert result["abstained"] is True
    assert result["unsupported_claim_count"] == 1
    assert result["source_document_count"] == 0


def test_generic_response_without_factual_claims_is_not_rejected():

    result = verify_grounded_answer(
        response="Hello! How can I help?",
        knowledge_context=None,
        knowledge_base_enabled=True,
    )

    assert result["verified"] is True
    assert result["abstained"] is False
    assert result["status"] == "no_factual_claims"
    assert result["claim_count"] == 0


def test_verification_is_skipped_when_knowledge_base_is_disabled():

    result = verify_grounded_answer(
        response=(
            "The subscription costs fifty dollars "
            "per month."
        ),
        knowledge_context=None,
        knowledge_base_enabled=False,
    )

    assert result["verified"] is True
    assert result["abstained"] is False
    assert result["status"] == "not_required"
    assert result["method"] == "disabled"


def test_numeric_word_normalization():

    context = make_context(
        "The return period is seven days "
        "from the purchase date."
    )

    result = verify_grounded_answer(
        response=(
            "The return period is 7 days "
            "from the purchase."
        ),
        knowledge_context=context,
        knowledge_base_enabled=True,
    )

    assert result["verified"] is True
    assert result["abstained"] is False


def test_multiple_documents_are_combined_for_evidence():

    context = make_context(
        "Customers can request a refund.",
        "Refund requests must be submitted within seven days.",
    )

    result = verify_grounded_answer(
        response=(
            "Customers can request a refund "
            "within seven days."
        ),
        knowledge_context=context,
        knowledge_base_enabled=True,
    )

    assert result["verified"] is True
    assert result["abstained"] is False
    assert result["source_document_count"] == 2


def test_unstructured_context_is_not_treated_as_verified_evidence():

    result = verify_grounded_answer(
        response=(
            "The warranty covers repairs "
            "for three years."
        ),
        knowledge_context=(
            "The warranty covers repairs for three years."
        ),
        knowledge_base_enabled=True,
    )

    assert result["abstained"] is True
    assert result["source_document_count"] == 0


def test_unsupported_claim_indices_are_returned():

    context = make_context(
        "The standard plan includes email support."
    )

    result = verify_grounded_answer(
        response=(
            "The standard plan includes email support. "
            "The enterprise plan includes unlimited "
            "telephone support."
        ),
        knowledge_context=context,
        knowledge_base_enabled=True,
    )

    assert result["unsupported_claim_indices"] == [2]


def test_verifier_metadata_is_returned():

    context = make_context(
        "Customers can contact support through email."
    )

    result = verify_grounded_answer(
        response=(
            "Customers can contact support through email."
        ),
        knowledge_context=context,
        knowledge_base_enabled=True,
    )

    assert result["method"] == "lexical_evidence_coverage"
    assert result["verifier_version"] == "1.0.0"
    assert result["minimum_support_ratio"] == 0.60
    assert result["source_document_count"] == 1


def test_abstention_message_is_not_empty():

    assert isinstance(ABSTENTION_MESSAGE, str)
    assert len(ABSTENTION_MESSAGE) > 20 
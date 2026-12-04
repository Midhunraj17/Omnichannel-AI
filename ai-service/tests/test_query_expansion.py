import pytest

from app.services.query_expansion import expand_query


def test_primary_variant_preserves_normalized_customer_query():
    result = expand_query("  Where   is my order?  ")
    assert result["normalized_query"] == "Where is my order?"
    assert result["variants"][0] == {
        "query": "Where is my order?",
        "variant_type": "primary",
    }


def test_keyword_variant_removes_low_information_words():
    result = expand_query("Where is my order status?")
    assert any(
        item["variant_type"] == "keyword"
        and item["query"] == "order status"
        for item in result["variants"]
    )


def test_synonym_variant_adds_bounded_retrieval_hints():
    result = expand_query("How can I get a refund?")
    synonym = next(
        item for item in result["variants"]
        if item["variant_type"] == "synonym"
    )
    assert "reimbursement" in synonym["query"]
    assert "money back" in synonym["query"]


def test_negated_query_does_not_receive_synonym_expansion():
    result = expand_query("I do not want a refund")
    assert result["has_negation"] is True
    assert all(
        item["variant_type"] != "synonym"
        for item in result["variants"]
    )


def test_query_variants_are_unique_and_bounded():
    result = expand_query("Please explain my refund policy")
    queries = [item["query"].casefold() for item in result["variants"]]
    assert len(result["variants"]) <= 3
    assert len(queries) == len(set(queries))


def test_identifier_is_retained_in_keyword_variant():
    result = expand_query("Where is order ORD-12345 right now?")
    assert any(
        "ORD-12345" in item["query"]
        for item in result["variants"]
    )


def test_empty_query_is_rejected():
    with pytest.raises(ValueError):
        expand_query("   ")


def test_unknown_domain_terms_do_not_get_invented_synonyms():
    result = expand_query("Explain my specialized workflow configuration")
    assert all(
        item["variant_type"] != "synonym"
        for item in result["variants"]
    )

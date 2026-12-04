import pytest

from app.services.query_preprocessing import preprocess_query


def test_normalizes_whitespace():
    result = preprocess_query("  Where   is   my order?  ")
    assert result["normalized_query"] == "Where is my order?"


def test_expands_contractions():
    result = preprocess_query("I can't access my account")
    assert result["normalized_query"] == "I cannot access my account"


def test_preserves_negation():
    result = preprocess_query("I don't want a refund")
    assert result["normalized_query"] == "I do not want a refund"
    assert result["has_negation"] is True


def test_preserves_order_identifiers():
    result = preprocess_query("Where's ORD-12345?")
    assert "ORD-12345" in result["normalized_query"]


def test_normalizes_repeated_punctuation():
    result = preprocess_query("Where is my order???")
    assert result["normalized_query"] == "Where is my order?"


def test_removes_polite_prefix():
    result = preprocess_query("Please help me with my order")
    assert result["normalized_query"] == "help me with my order"


def test_detects_question():
    assert preprocess_query("Where is my refund?")["query_type"] == "question"


def test_detects_command():
    assert preprocess_query("Track my order")["query_type"] == "command"


def test_detects_fragment():
    assert preprocess_query("Refund policy")["query_type"] == "fragment"


def test_detects_statement():
    assert preprocess_query(
        "My payment failed yesterday"
    )["query_type"] == "statement"


def test_unicode_normalization():
    result = preprocess_query("Price: ＄100")
    assert result["normalized_query"] == "Price: $100"


def test_removes_zero_width_characters():
    result = preprocess_query("refund\u200b policy")
    assert result["normalized_query"] == "refund policy"


def test_reports_modifications():
    result = preprocess_query("  I can't login  ")
    assert result["was_modified"] is True
    assert "contraction_expansion" in result["modifications"]


def test_unchanged_query_reports_no_modification():
    result = preprocess_query("Refund policy")
    assert result["was_modified"] is False
    assert result["modifications"] == []


def test_empty_query_rejected():
    with pytest.raises(ValueError):
        preprocess_query("   ")


def test_non_string_query_rejected():
    with pytest.raises(ValueError):
        preprocess_query(123)


def test_query_length_limit():
    with pytest.raises(ValueError):
        preprocess_query("a" * 5001)


def test_negation_is_not_removed():
    result = preprocess_query("I never received my order")
    assert "never" in result["normalized_query"]
    assert result["has_negation"] is True


def test_multiple_contractions():
    result = preprocess_query("I don't know what's happening")
    assert result["normalized_query"] == (
        "I do not know what is happening"
    )


def test_query_type_detects_question_without_question_mark():
    result = preprocess_query("Where is my order")
    assert result["query_type"] == "question"

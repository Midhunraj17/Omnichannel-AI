import pytest

from app.services.ticket_triage import (
    triage_ticket,
)


# =========================================================
# TEST DATA
# =========================================================

@pytest.mark.parametrize(
    "intent, expected_category, expected_subcategory",
    [
        ("ORDER_TRACKING", "ORDER", "tracking"),
        ("ORDER_STATUS", "ORDER", "status"),
        ("CANCELLATION_REQUEST", "ORDER", "cancellation"),
        ("PAYMENT_ISSUE", "PAYMENT", "payment_failure"),
        ("PAYMENT_STATUS", "PAYMENT", "payment_status"),
        ("REFUND_REQUEST", "REFUND", "refund_request"),
        ("RETURN_REQUEST", "RETURN", "return_request"),
        ("ACCOUNT_ACCESS_ISSUE", "ACCOUNT", "account_access"),
        ("PASSWORD_RESET", "ACCOUNT", "password_reset"),
        ("TECHNICAL_ISSUE", "TECHNICAL", "technical_failure"),
        ("PRODUCT_ISSUE", "PRODUCT", "product_defect"),
        ("SERVICE_ISSUE", "SERVICE", "service_unavailable"),
        ("COMPLAINT", "COMPLAINT", "service_complaint"),
        ("FEEDBACK", "OTHER", "customer_feedback"),
        ("TICKET_CREATE", "OTHER", "general_support"),
        ("TICKET_UPDATE", "OTHER", "ticket_update"),
        ("TICKET_STATUS", "OTHER", "ticket_status"),
    ],
)
def test_all_support_intents_map_correctly(
    intent,
    expected_category,
    expected_subcategory,
):
    result = triage_ticket(
        primary_intent=intent,
        intents=[intent],
        message="I need assistance with this issue.",
    )

    assert result is not None
    assert result.category == expected_category
    assert result.subcategory == expected_subcategory


# =========================================================
# SUPPORT INTENT DETECTION
# =========================================================

@pytest.mark.parametrize(
    "intent",
    [
        "GREETING",
        "GENERAL_QUESTION",
        "PRODUCT_INFORMATION",
        "SMALL_TALK",
        "UNKNOWN",
        "AMBIGUOUS",
    ],
)
def test_non_support_intents_do_not_generate_ticket_triage(
    intent,
):
    result = triage_ticket(
        primary_intent=intent,
        intents=[intent],
        message="Hello, how are you?",
    )

    assert result is None


def test_secondary_support_intent_is_detected():
    result = triage_ticket(
        primary_intent="GENERAL_QUESTION",
        intents=[
            "GENERAL_QUESTION",
            "PAYMENT_ISSUE",
        ],
        message="My payment failed.",
    )

    assert result is not None
    assert result.category == "PAYMENT"


# =========================================================
# CONFIDENCE AND HUMAN REVIEW
# =========================================================

@pytest.mark.parametrize(
    "confidence",
    [0.0, 0.1, 0.3, 0.5],
)
def test_low_confidence_classification_requires_human_review(
    confidence,
):
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=["PAYMENT_ISSUE"],
        message="Payment issue.",
        intent_confidence=confidence,
    )

    assert result.requires_human_review is True


def test_high_confidence_classification_does_not_require_review():
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=["PAYMENT_ISSUE"],
        message="My payment failed.",
        intent_confidence=0.95,
    )

    assert result.requires_human_review is False


def test_confidence_is_bounded_to_valid_range():
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=["PAYMENT_ISSUE"],
        message="Payment failed.",
        intent_confidence=5.0,
    )

    assert 0.0 <= result.confidence <= 1.0


def test_invalid_confidence_defaults_safely():
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=["PAYMENT_ISSUE"],
        message="Payment failed.",
        intent_confidence="invalid",
    )

    assert result is not None
    assert result.confidence <= 0.60
    assert result.requires_human_review is True


# =========================================================
# SENTIMENT CLASSIFICATION
# =========================================================

@pytest.mark.parametrize(
    "message",
    [
        "I am angry about this service.",
        "This is terrible.",
        "I am disappointed.",
        "The payment failed.",
        "This is unacceptable.",
    ],
)
def test_negative_customer_sentiment(message):
    result = triage_ticket(
        primary_intent="COMPLAINT",
        intents=["COMPLAINT"],
        message=message,
    )

    assert result.sentiment == "NEGATIVE"


@pytest.mark.parametrize(
    "message",
    [
        "Thank you for your help.",
        "Excellent service.",
        "I am happy with the support.",
    ],
)
def test_positive_customer_sentiment(message):
    result = triage_ticket(
        primary_intent="FEEDBACK",
        intents=["FEEDBACK"],
        message=message,
    )

    assert result.sentiment == "POSITIVE"


def test_neutral_customer_sentiment():
    result = triage_ticket(
        primary_intent="ORDER_STATUS",
        intents=["ORDER_STATUS"],
        message="Can you check my order status?",
    )

    assert result.sentiment == "NEUTRAL"


# =========================================================
# LABEL EXTRACTION
# =========================================================

def test_multiple_labels_are_extracted():
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=["PAYMENT_ISSUE"],
        message=(
            "My payment failed. "
            "The transaction was charged twice. "
            "I want a refund."
        ),
    )

    assert "payment" in result.labels
    assert "refund" in result.labels
    assert len(result.labels) == len(set(result.labels))


def test_label_extraction_is_case_insensitive():
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=["PAYMENT_ISSUE"],
        message="PAYMENT FAILED AND MONEY DEDUCTED.",
    )

    assert "payment" in result.labels


def test_label_extraction_respects_word_boundaries():
    result = triage_ticket(
        primary_intent="TECHNICAL_ISSUE",
        intents=["TECHNICAL_ISSUE"],
        message="The application is functioning correctly.",
    )

    assert "technical" not in result.labels or (
        result.category.casefold() == "technical"
    )


def test_labels_are_limited_to_twenty():
    result = triage_ticket(
        primary_intent="TECHNICAL_ISSUE",
        intents=["TECHNICAL_ISSUE"],
        message=(
            "payment refund delivery order account login "
            "password authentication bug crash error "
            "product damaged broken service unavailable "
            "complaint disappointed transaction shipment "
            "purchase api"
        ),
    )

    assert len(result.labels) <= 20


# =========================================================
# MULTI-ISSUE CLASSIFICATION
# =========================================================

def test_multiple_support_categories_are_preserved():
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=[
            "PAYMENT_ISSUE",
            "REFUND_REQUEST",
            "TECHNICAL_ISSUE",
        ],
        message=(
            "My payment failed, "
            "I need a refund, "
            "and the application is crashing."
        ),
    )

    assert result.category == "PAYMENT"

    categories = {
        issue.category
        for issue in result.issues
    }

    assert "PAYMENT" in categories
    assert "REFUND" in categories
    assert "TECHNICAL" in categories


def test_duplicate_categories_are_not_added_as_separate_issues():
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=[
            "PAYMENT_ISSUE",
            "PAYMENT_STATUS",
        ],
        message="My payment failed.",
    )

    assert len(result.issues) == 1


def test_issue_count_never_exceeds_ten():
    intents = [
        "ORDER_TRACKING",
        "ORDER_STATUS",
        "CANCELLATION_REQUEST",
        "PAYMENT_ISSUE",
        "PAYMENT_STATUS",
        "REFUND_REQUEST",
        "RETURN_REQUEST",
        "ACCOUNT_ACCESS_ISSUE",
        "PASSWORD_RESET",
        "TECHNICAL_ISSUE",
        "PRODUCT_ISSUE",
        "SERVICE_ISSUE",
        "COMPLAINT",
        "FEEDBACK",
    ]

    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=intents,
        message="I have multiple support issues.",
    )

    assert len(result.issues) <= 10


# =========================================================
# CLASSIFICATION METHOD
# =========================================================

@pytest.mark.parametrize(
    "method, expected",
    [
        ("cohere", "hybrid"),
        ("COHERE", "hybrid"),
        ("rules", "rules"),
        ("RULES", "rules"),
        ("unknown", "rules"),
    ],
)
def test_classification_method_normalization(
    method,
    expected,
):
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=["PAYMENT_ISSUE"],
        message="My payment failed.",
        intent_method=method,
    )

    assert result.classification_method == expected


# =========================================================
# PRIORITY AND SLA INTEGRATION
# =========================================================

def test_critical_security_incident_requires_escalation():
    result = triage_ticket(
        primary_intent="ACCOUNT_ACCESS_ISSUE",
        intents=["ACCOUNT_ACCESS_ISSUE"],
        message=(
            "My account was hacked "
            "and there is unauthorized access."
        ),
    )

    assert result.priority == "P1_CRITICAL"
    assert result.severity == "CRITICAL"
    assert result.escalation_required is True
    assert result.first_response_sla_hours == 1


def test_normal_request_receives_standard_priority():
    result = triage_ticket(
        primary_intent="ORDER_STATUS",
        intents=["ORDER_STATUS"],
        message="Can you check my order status?",
    )

    assert result.priority == "P3_NORMAL"
    assert result.escalation_required is False


def test_priority_score_is_always_bounded():
    result = triage_ticket(
        primary_intent="COMPLAINT",
        intents=["COMPLAINT"],
        message=(
            "Urgent fraud! Account hacked! "
            "Unauthorized access! "
            "System is down! "
        ) * 10,
    )

    assert 0 <= result.priority_score <= 100


def test_priority_reason_codes_are_generated():
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=["PAYMENT_ISSUE"],
        message="My payment failed and this is urgent.",
    )

    assert result.priority_reason_codes

    assert any(
        code.startswith("impact:")
        for code in result.priority_reason_codes
    )

    assert any(
        code.startswith("urgency:")
        for code in result.priority_reason_codes
    )


# =========================================================
# FINAL RESULT VALIDATION
# =========================================================

def test_ticket_triage_returns_complete_structured_result():
    result = triage_ticket(
        primary_intent="PAYMENT_ISSUE",
        intents=["PAYMENT_ISSUE"],
        message="My payment failed.",
    )

    assert result.applicable is True
    assert result.category
    assert result.subcategory
    assert result.priority
    assert result.severity
    assert result.reason
    assert result.classification_method
    assert result.first_response_sla_hours > 0
    assert result.resolution_sla_hours > 0
    assert isinstance(result.labels, list)
    assert isinstance(result.issues, list)
    assert isinstance(result.priority_reason_codes, list)

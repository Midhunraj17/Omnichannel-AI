"""Shared deterministic test configuration.

These fixtures isolate selected orchestration tests from external
Cohere API availability.

Production services and provider integration code remain unchanged.
"""

from __future__ import annotations

import pytest

from app.services import entity_service, intent_service
from app.services.intent_rules import classify_with_rules


def _deterministic_intent_classification(request):
    """Use deterministic rules instead of an external Cohere request."""

    rule_result = classify_with_rules(request.message)

    if rule_result is not None:
        return rule_result

    return {
        "primary_intent": "GREETING",
        "intents": [
            {
                "name": "GREETING",
                "confidence": 0.99,
            }
        ],
        "confidence": 0.99,
        "classification_method": "rules",
        "handoff_requested": False,
        "requires_clarification": False,
    }


@pytest.fixture(autouse=True)
def isolate_selected_orchestration_tests(
    monkeypatch,
    request,
):
    """Prevent selected orchestration tests from making provider calls."""

    module_name = request.module.__name__

    test_name = (
        getattr(request.node, "originalname", None)
        or request.node.name
    )

    orchestration_modules = {
        "test_orchestrator_api",
        "test_phase4_evaluation",
    }

    if any(
        module_name.endswith(name)
        for name in orchestration_modules
    ):
        monkeypatch.setattr(
            intent_service,
            "_classify_with_cohere",
            _deterministic_intent_classification,
        )

    if (
        module_name.endswith("test_pipeline_failures")
        and test_name == "test_response_generation_failure_returns_safe_fallback"
    ):
        monkeypatch.setattr(
            intent_service,
            "_classify_with_cohere",
            _deterministic_intent_classification,
        )

        monkeypatch.setattr(
            entity_service,
            "_cohere_extract",
            lambda request, allowed: [],
        )
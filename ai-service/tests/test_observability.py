"""Tests for Phase 6.11 observability metrics."""

import pytest

from app.services.observability import (
    ObservabilityMetrics,
)


@pytest.fixture
def metrics():

    return ObservabilityMetrics(
        input_cost_per_million=2.0,
        output_cost_per_million=8.0,
    )


def test_initial_snapshot(metrics):

    snapshot = metrics.get_snapshot()

    assert snapshot["success"] is True

    assert snapshot["totals"]["requests"] == 0

    assert snapshot["totals"]["successes"] == 0

    assert snapshot["totals"]["failures"] == 0

    assert snapshot["totals"]["total_tokens"] == 0


def test_success_metrics_are_recorded(metrics):

    metrics.record_success(
        "cohere_chat",
        latency_ms=100,
        input_tokens=1000,
        output_tokens=500,
        retries=1,
    )

    snapshot = metrics.get_snapshot()

    totals = snapshot["totals"]

    assert totals["requests"] == 1

    assert totals["successes"] == 1

    assert totals["failures"] == 0

    assert totals["input_tokens"] == 1000

    assert totals["output_tokens"] == 500

    assert totals["total_tokens"] == 1500

    assert totals["retries"] == 1


def test_cost_calculation(metrics):

    metrics.record_success(
        "cohere_chat",
        latency_ms=100,
        input_tokens=1_000_000,
        output_tokens=500_000,
    )

    snapshot = metrics.get_snapshot()

    expected_cost = 2.0 + 4.0

    assert snapshot["totals"]["estimated_cost"] == pytest.approx(
        expected_cost
    )


def test_failure_metrics_are_recorded(metrics):

    metrics.record_failure(
        "cohere_chat",
        latency_ms=250,
        retries=2,
    )

    snapshot = metrics.get_snapshot()

    totals = snapshot["totals"]

    assert totals["requests"] == 1

    assert totals["successes"] == 0

    assert totals["failures"] == 1

    assert totals["retries"] == 2


def test_success_and_failure_aggregation(metrics):

    metrics.record_success(
        "cohere_chat",
        latency_ms=100,
        input_tokens=100,
        output_tokens=50,
    )

    metrics.record_failure(
        "cohere_chat",
        latency_ms=300,
    )

    snapshot = metrics.get_snapshot()

    operation = snapshot["operations"]["cohere_chat"]

    assert operation["requests"] == 2

    assert operation["successes"] == 1

    assert operation["failures"] == 1

    assert operation["average_latency_ms"] == pytest.approx(200)

    assert operation["max_latency_ms"] == 300

    assert operation["success_rate"] == pytest.approx(0.5)

    assert operation["failure_rate"] == pytest.approx(0.5)


def test_operations_are_tracked_separately(metrics):

    metrics.record_success(
        "cohere_chat",
        latency_ms=100,
    )

    metrics.record_success(
        "query_embedding",
        latency_ms=50,
    )

    snapshot = metrics.get_snapshot()

    assert "cohere_chat" in snapshot["operations"]

    assert "query_embedding" in snapshot["operations"]

    assert snapshot["operations"]["cohere_chat"]["requests"] == 1

    assert snapshot["operations"]["query_embedding"]["requests"] == 1


def test_reset_clears_metrics(metrics):

    metrics.record_success(
        "cohere_chat",
        latency_ms=100,
        input_tokens=100,
    )

    metrics.reset()

    snapshot = metrics.get_snapshot()

    assert snapshot["totals"]["requests"] == 0

    assert snapshot["totals"]["input_tokens"] == 0

    assert snapshot["operations"] == {}


def test_empty_operation_name_rejected(metrics):

    with pytest.raises(ValueError):

        metrics.record_success(
            "",
            latency_ms=100,
        )


def test_negative_latency_rejected(metrics):

    with pytest.raises(ValueError):

        metrics.record_success(
            "cohere_chat",
            latency_ms=-1,
        )


def test_negative_token_count_rejected(metrics):

    with pytest.raises(ValueError):

        metrics.record_success(
            "cohere_chat",
            latency_ms=100,
            input_tokens=-10,
        )


def test_negative_retry_count_rejected(metrics):

    with pytest.raises(ValueError):

        metrics.record_failure(
            "cohere_chat",
            latency_ms=100,
            retries=-1,
        )


def test_negative_pricing_rejected():

    with pytest.raises(ValueError):

        ObservabilityMetrics(
            input_cost_per_million=-1,
        )


def test_zero_token_usage_has_zero_cost(metrics):

    metrics.record_success(
        "cohere_chat",
        latency_ms=50,
    )

    snapshot = metrics.get_snapshot()

    assert snapshot["totals"]["estimated_cost"] == 0.0


def test_latency_statistics_are_independent_per_operation(metrics):

    metrics.record_success(
        "cohere_chat",
        latency_ms=100,
    )

    metrics.record_success(
        "query_embedding",
        latency_ms=500,
    )

    snapshot = metrics.get_snapshot()

    assert (
        snapshot["operations"]["cohere_chat"]["average_latency_ms"]
        == 100
    )

    assert (
        snapshot["operations"]["query_embedding"]["average_latency_ms"]
        == 500
    )
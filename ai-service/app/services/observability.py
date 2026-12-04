"""Thread-safe observability metrics for the AI service."""

from __future__ import annotations

import threading
import time

from collections import defaultdict
from typing import Any


class ObservabilityMetrics:
    """
    Process-local observability collector.

    Tracks:
    - Request counts
    - Success and failure counts
    - Latency statistics
    - Token consumption
    - Estimated model costs
    - Retry attempts

    No customer prompts, responses, API keys, or personal data
    are stored in this collector.
    """

    def __init__(
        self,
        *,
        input_cost_per_million: float = 0.0,
        output_cost_per_million: float = 0.0,
    ) -> None:

        if input_cost_per_million < 0:
            raise ValueError(
                "Input token cost cannot be negative."
            )

        if output_cost_per_million < 0:
            raise ValueError(
                "Output token cost cannot be negative."
            )

        self.input_cost_per_million = float(
            input_cost_per_million
        )

        self.output_cost_per_million = float(
            output_cost_per_million
        )

        self._lock = threading.RLock()

        self._operations = defaultdict(
            self._new_operation_metrics
        )

        self._started_at = time.time()

    @staticmethod
    def _new_operation_metrics() -> dict[str, Any]:

        return {
            "requests": 0,
            "successes": 0,
            "failures": 0,
            "total_latency_ms": 0.0,
            "max_latency_ms": 0.0,
            "input_tokens": 0,
            "output_tokens": 0,
            "retries": 0,
            "estimated_cost": 0.0,
        }

    def record_success(
        self,
        operation: str,
        *,
        latency_ms: float,
        input_tokens: int = 0,
        output_tokens: int = 0,
        retries: int = 0,
    ) -> None:

        self._validate_operation(operation)

        self._validate_non_negative(
            latency_ms,
            "latency_ms",
        )

        self._validate_non_negative(
            input_tokens,
            "input_tokens",
        )

        self._validate_non_negative(
            output_tokens,
            "output_tokens",
        )

        self._validate_non_negative(
            retries,
            "retries",
        )

        estimated_cost = (
            input_tokens
            * self.input_cost_per_million
            / 1_000_000
        ) + (
            output_tokens
            * self.output_cost_per_million
            / 1_000_000
        )

        with self._lock:

            metrics = self._operations[operation]

            metrics["requests"] += 1

            metrics["successes"] += 1

            metrics["total_latency_ms"] += latency_ms

            metrics["max_latency_ms"] = max(
                metrics["max_latency_ms"],
                latency_ms,
            )

            metrics["input_tokens"] += input_tokens

            metrics["output_tokens"] += output_tokens

            metrics["retries"] += retries

            metrics["estimated_cost"] += estimated_cost

    def record_failure(
        self,
        operation: str,
        *,
        latency_ms: float,
        retries: int = 0,
    ) -> None:

        self._validate_operation(operation)

        self._validate_non_negative(
            latency_ms,
            "latency_ms",
        )

        self._validate_non_negative(
            retries,
            "retries",
        )

        with self._lock:

            metrics = self._operations[operation]

            metrics["requests"] += 1

            metrics["failures"] += 1

            metrics["total_latency_ms"] += latency_ms

            metrics["max_latency_ms"] = max(
                metrics["max_latency_ms"],
                latency_ms,
            )

            metrics["retries"] += retries

    def get_snapshot(self) -> dict[str, Any]:

        with self._lock:

            operations = {}

            total_requests = 0
            total_successes = 0
            total_failures = 0
            total_input_tokens = 0
            total_output_tokens = 0
            total_retries = 0
            total_cost = 0.0

            for name, metrics in self._operations.items():

                snapshot = dict(metrics)

                requests = snapshot["requests"]

                snapshot["average_latency_ms"] = (
                    snapshot["total_latency_ms"] / requests
                    if requests
                    else 0.0
                )

                snapshot["success_rate"] = (
                    snapshot["successes"] / requests
                    if requests
                    else 0.0
                )

                snapshot["failure_rate"] = (
                    snapshot["failures"] / requests
                    if requests
                    else 0.0
                )

                operations[name] = snapshot

                total_requests += requests

                total_successes += snapshot["successes"]

                total_failures += snapshot["failures"]

                total_input_tokens += snapshot["input_tokens"]

                total_output_tokens += snapshot["output_tokens"]

                total_retries += snapshot["retries"]

                total_cost += snapshot["estimated_cost"]

            return {
                "success": True,
                "scope": "process_local",
                "started_at": self._started_at,
                "uptime_seconds": max(
                    0.0,
                    time.time() - self._started_at,
                ),
                "totals": {
                    "requests": total_requests,
                    "successes": total_successes,
                    "failures": total_failures,
                    "input_tokens": total_input_tokens,
                    "output_tokens": total_output_tokens,
                    "total_tokens": (
                        total_input_tokens
                        + total_output_tokens
                    ),
                    "retries": total_retries,
                    "estimated_cost": round(
                        total_cost,
                        10,
                    ),
                    "success_rate": (
                        total_successes / total_requests
                        if total_requests
                        else 0.0
                    ),
                    "failure_rate": (
                        total_failures / total_requests
                        if total_requests
                        else 0.0
                    ),
                },
                "pricing": {
                    "input_cost_per_million": (
                        self.input_cost_per_million
                    ),
                    "output_cost_per_million": (
                        self.output_cost_per_million
                    ),
                    "currency": "USD",
                },
                "operations": operations,
            }

    def reset(self) -> None:

        with self._lock:

            self._operations.clear()

            self._started_at = time.time()

    @staticmethod
    def _validate_operation(operation: str) -> None:

        if (
            not isinstance(operation, str)
            or not operation.strip()
        ):
            raise ValueError(
                "Operation name must be a non-empty string."
            )

    @staticmethod
    def _validate_non_negative(
        value,
        field_name: str,
    ) -> None:

        if (
            not isinstance(value, (int, float))
            or isinstance(value, bool)
            or value < 0
        ):
            raise ValueError(
                f"{field_name} must be a non-negative number."
            )


def _read_pricing_from_environment() -> tuple[float, float]:

    import os

    try:

        input_price = float(
            os.getenv(
                "COHERE_INPUT_COST_PER_MILLION",
                "0",
            )
        )

        output_price = float(
            os.getenv(
                "COHERE_OUTPUT_COST_PER_MILLION",
                "0",
            )
        )

    except ValueError as error:

        raise RuntimeError(
            "Invalid Cohere pricing configuration."
        ) from error

    if input_price < 0 or output_price < 0:

        raise RuntimeError(
            "Cohere pricing values cannot be negative."
        )

    return input_price, output_price


_input_price, _output_price = (
    _read_pricing_from_environment()
)


observability_metrics = ObservabilityMetrics(
    input_cost_per_million=_input_price,
    output_cost_per_million=_output_price,
)


def get_observability_snapshot() -> dict[str, Any]:
    """Return the current observability snapshot."""

    return observability_metrics.get_snapshot()
"""Cohere Chat integration with retries and observability."""

import random
import time

from app.core.config import settings

from app.services.cohere_client import get_cohere_client

from app.services.prompt_manager import build_chat_messages

from app.services.usage_tracker import extract_usage

from app.services.observability import (
    observability_metrics,
)


class LLMServiceError(RuntimeError):
    """Safe application-level error for Cohere failures."""


def _status_code(error):

    response = getattr(
        error,
        "response",
        None,
    )

    return (
        getattr(response, "status_code", None)
        or getattr(error, "status_code", None)
    )


def _is_retryable(error):

    status = _status_code(error)

    if status in {
        408,
        425,
        429,
        500,
        502,
        503,
        504,
    }:
        return True

    name = type(error).__name__.lower()

    return any(
        token in name
        for token in (
            "timeout",
            "connection",
            "network",
        )
    )


def _extract_text(response):

    message = getattr(
        response,
        "message",
        None,
    )

    content = (
        getattr(message, "content", None)
        or []
    )

    for item in content:

        if getattr(item, "type", None) == "text":

            text = getattr(
                item,
                "text",
                None,
            )

            if isinstance(text, str) and text.strip():

                return text.strip()

    raise LLMServiceError(
        "Cohere returned no text content."
    )


def generate_response_with_metadata(
    user_message,
    history=None,
    system_prompt=None,
):
    """Generate a response and record operational metrics."""

    started_at = time.perf_counter()

    retry_count = 0

    try:

        messages = build_chat_messages(
            user_message=user_message,
            history=history,
            system_prompt=system_prompt,
        )

        client = get_cohere_client()

        attempts = (
            settings.COHERE_MAX_RETRIES + 1
        )

        for attempt in range(attempts):

            try:

                response = client.chat(
                    model=settings.COHERE_CHAT_MODEL,
                    messages=messages,
                    max_tokens=settings.COHERE_MAX_TOKENS,
                    temperature=settings.COHERE_TEMPERATURE,
                )

                response_text = _extract_text(
                    response
                )

                usage = extract_usage(
                    response
                )

                input_tokens = int(
                    usage.get("input_tokens", 0)
                )

                output_tokens = int(
                    usage.get("output_tokens", 0)
                )

                latency_ms = (
                    time.perf_counter() - started_at
                ) * 1000

                observability_metrics.record_success(
                    "cohere_chat",
                    latency_ms=latency_ms,
                    input_tokens=input_tokens,
                    output_tokens=output_tokens,
                    retries=retry_count,
                )

                return {
                    "response": response_text,
                    "model": settings.COHERE_CHAT_MODEL,
                    "finish_reason": getattr(
                        response,
                        "finish_reason",
                        None,
                    ),
                    "usage": usage,
                }

            except LLMServiceError:

                raise

            except Exception as error:

                if (
                    attempt >= attempts - 1
                    or not _is_retryable(error)
                ):

                    raise LLMServiceError(
                        "Language model service is temporarily unavailable."
                    ) from error

                retry_count += 1

                delay = (
                    settings.COHERE_RETRY_BASE_SECONDS
                    * (2 ** attempt)
                )

                delay = min(
                    delay,
                    settings.COHERE_RETRY_MAX_SECONDS,
                )

                time.sleep(
                    delay
                    + random.uniform(
                        0,
                        delay * 0.1,
                    )
                )

    except Exception:

        latency_ms = (
            time.perf_counter() - started_at
        ) * 1000

        observability_metrics.record_failure(
            "cohere_chat",
            latency_ms=latency_ms,
            retries=retry_count,
        )

        raise


def generate_response(user_message):
    """Backward-compatible string response."""

    return generate_response_with_metadata(
        user_message
    )["response"]
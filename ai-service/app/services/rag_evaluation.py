"""Deterministic evaluation framework for RAG pipelines."""

from __future__ import annotations

import math
import re

from typing import Any


DEFAULT_TOP_K = 5

DEFAULT_THRESHOLDS = {
    "minimum_recall_at_k": 0.80,
    "minimum_answer_fact_coverage": 0.80,
    "minimum_citation_coverage": 1.0,
}


class EvaluationError(ValueError):
    """Raised when an evaluation case is malformed."""


def _validate_string(value: Any, field: str) -> str:

    if not isinstance(value, str) or not value.strip():
        raise EvaluationError(
            f"{field} must be a non-empty string."
        )

    return value.strip()


def _validate_string_list(
    value: Any,
    field: str,
) -> list[str]:

    if not isinstance(value, list):
        raise EvaluationError(
            f"{field} must be a list."
        )

    result = []

    for item in value:

        if not isinstance(item, str) or not item.strip():
            raise EvaluationError(
                f"{field} must contain non-empty strings."
            )

        result.append(item.strip())

    return result


def _normalize_text(text: str) -> str:

    tokens = re.findall(
        r"[a-z0-9]+",
        text.casefold(),
    )

    return " ".join(tokens)


def _fact_tokens(text: str) -> list[str]:

    tokens = re.findall(
        r"[a-z0-9]+",
        text.casefold(),
    )

    stop_words = {
        "a", "an", "and", "are", "as", "at", "be",
        "been", "being", "but", "by", "can", "could",
        "do", "does", "for", "from", "had", "has",
        "have", "he", "her", "hers", "him", "his",
        "how", "i", "in", "into", "is", "it", "its",
        "may", "might", "must", "of", "on", "or",
        "our", "ours", "she", "should", "that", "the",
        "their", "theirs", "them", "there", "these",
        "they", "this", "those", "to", "was", "we",
        "were", "what", "when", "where", "which",
        "who", "will", "with", "would", "you",
        "your", "yours",
    }

    return [
        token
        for token in tokens
        if token not in stop_words
    ]


def _contains_ordered_fact(
    sentence_tokens: list[str],
    fact_tokens: list[str],
) -> bool:

    if not fact_tokens:
        return False

    position = 0

    for token in sentence_tokens:

        if token == fact_tokens[position]:

            position += 1

            if position == len(fact_tokens):
                return True

    return False


def _deduplicate(values: list[str]) -> list[str]:

    return list(dict.fromkeys(values))


def _calculate_precision(
    relevant_count: int,
    k: int,
) -> float:

    return relevant_count / k


def _calculate_recall(
    relevant_count: int,
    relevant_total: int,
) -> float:

    if relevant_total == 0:
        return 1.0

    return relevant_count / relevant_total


def _calculate_mrr(
    ranked_relevance: list[int],
) -> float:

    for rank, relevance in enumerate(
        ranked_relevance,
        start=1,
    ):

        if relevance:
            return 1.0 / rank

    return 0.0


def _calculate_ndcg(
    ranked_relevance: list[int],
    relevant_total: int,
) -> float:

    if relevant_total == 0:
        return 1.0

    dcg = sum(
        relevance / math.log2(rank + 1)
        for rank, relevance in enumerate(
            ranked_relevance,
            start=1,
        )
    )

    ideal_relevance = [
        1
    ] * min(
        relevant_total,
        len(ranked_relevance),
    )

    ideal_dcg = sum(
        relevance / math.log2(rank + 1)
        for rank, relevance in enumerate(
            ideal_relevance,
            start=1,
        )
    )

    if ideal_dcg == 0:
        return 0.0

    return dcg / ideal_dcg


def evaluate_retrieval(
    expected_relevant_source_ids: list[str],
    retrieved_source_ids: list[str],
    *,
    k: int = DEFAULT_TOP_K,
) -> dict[str, Any]:

    if not isinstance(k, int) or isinstance(k, bool) or k < 1:
        raise EvaluationError(
            "k must be a positive integer."
        )

    expected = set(
        _deduplicate(expected_relevant_source_ids)
    )

    retrieved = _deduplicate(
        retrieved_source_ids
    )

    if not expected:

        return {
            "applicable": False,
            "precision_at_k": None,
            "recall_at_k": None,
            "mrr": None,
            "ndcg_at_k": None,
            "relevant_retrieved": 0,
            "relevant_total": 0,
            "retrieved_count": len(retrieved),
        }

    top_results = retrieved[:k]

    relevance = [
        1 if source_id in expected else 0
        for source_id in top_results
    ]

    relevance.extend(
        [0] * (k - len(relevance))
    )

    relevant_retrieved = sum(relevance)

    return {
        "applicable": True,
        "precision_at_k": _calculate_precision(
            relevant_retrieved,
            k,
        ),
        "recall_at_k": _calculate_recall(
            relevant_retrieved,
            len(expected),
        ),
        "mrr": _calculate_mrr(relevance),
        "ndcg_at_k": _calculate_ndcg(
            relevance,
            len(expected),
        ),
        "relevant_retrieved": relevant_retrieved,
        "relevant_total": len(expected),
        "retrieved_count": len(retrieved),
    }


def evaluate_answer_facts(
    answer: str,
    expected_facts: list[str],
) -> dict[str, Any]:

    applicable_facts = [
        (original, _fact_tokens(original))
        for original in expected_facts
    ]

    applicable_facts = [
        (original, tokens)
        for original, tokens in applicable_facts
        if tokens
    ]

    if not applicable_facts:

        return {
            "applicable": False,
            "expected_fact_count": 0,
            "matched_fact_count": 0,
            "coverage": 1.0,
            "matched_facts": [],
            "missing_facts": [],
        }

    sentences = re.split(
        r"(?<=[.!?])\s+|[\r\n]+",
        answer,
    )

    sentence_tokens = [
        _fact_tokens(sentence)
        for sentence in sentences
        if sentence.strip()
    ]

    negations = {
        "not",
        "never",
        "no",
        "cannot",
        "cant",
        "without",
        "neither",
        "nor",
    }

    matched = []
    missing = []

    for original, fact_tokens in applicable_facts:

        fact_matched = False

        for tokens in sentence_tokens:

            # Do not treat an explicitly negated statement
            # as evidence for a positive expected fact.
            if negations.intersection(tokens):
                continue

            if _contains_ordered_fact(
                tokens,
                fact_tokens,
            ):

                fact_matched = True
                break

        if fact_matched:
            matched.append(original)
        else:
            missing.append(original)

    coverage = (
        len(matched) / len(applicable_facts)
    )

    return {
        "applicable": True,
        "expected_fact_count": len(applicable_facts),
        "matched_fact_count": len(matched),
        "coverage": coverage,
        "matched_facts": matched,
        "missing_facts": missing,
    }


def evaluate_citations(
    expected_relevant_source_ids: list[str],
    retrieved_source_ids: list[str],
    cited_source_ids: list[str],
) -> dict[str, Any]:

    expected = set(
        _deduplicate(expected_relevant_source_ids)
    )

    retrieved = set(
        _deduplicate(retrieved_source_ids)
    )

    cited = _deduplicate(cited_source_ids)

    cited_set = set(cited)

    invalid = sorted(
        cited_set - retrieved
    )

    if not expected:
        coverage = None
    else:
        coverage = (
            len(cited_set & expected)
            / len(expected)
        )

    precision = (
        (len(cited_set) - len(invalid))
        / len(cited_set)
        if cited_set
        else 1.0
    )

    return {
        "valid": len(invalid) == 0,
        "citation_precision": precision,
        "citation_coverage": coverage,
        "cited_source_count": len(cited),
        "invalid_source_ids": invalid,
        "valid_source_ids": sorted(
            cited_set & retrieved
        ),
    }


def _validate_case(case: dict[str, Any]) -> dict[str, Any]:

    if not isinstance(case, dict):
        raise EvaluationError(
            "Every evaluation case must be an object."
        )

    normalized = dict(case)

    normalized["case_id"] = _validate_string(
        case.get("case_id"),
        "case_id",
    )

    normalized["query"] = _validate_string(
        case.get("query"),
        "query",
    )

    normalized["answer"] = _validate_string(
        case.get("answer", ""),
        "answer",
    )

    for field in (
        "expected_relevant_source_ids",
        "retrieved_source_ids",
        "expected_answer_facts",
        "cited_source_ids",
    ):

        normalized[field] = _validate_string_list(
            case.get(field, []),
            field,
        )

    for field in (
        "should_abstain",
        "actual_abstained",
    ):

        if not isinstance(case.get(field), bool):
            raise EvaluationError(
                f"{field} must be a boolean."
            )

    for field in (
        "expected_status",
        "actual_status",
    ):

        value = case.get(field)

        if value is not None:
            normalized[field] = _validate_string(
                value,
                field,
            )

    return normalized


def evaluate_case(
    case: dict[str, Any],
    *,
    k: int = DEFAULT_TOP_K,
    thresholds: dict[str, float] | None = None,
) -> dict[str, Any]:

    case = _validate_case(case)

    configured_thresholds = dict(
        DEFAULT_THRESHOLDS
    )

    if thresholds is not None:

        if not isinstance(thresholds, dict):
            raise EvaluationError(
                "thresholds must be a dictionary."
            )

        configured_thresholds.update(thresholds)

    for name, value in configured_thresholds.items():

        if (
            not isinstance(value, (int, float))
            or isinstance(value, bool)
            or not 0 <= value <= 1
        ):

            raise EvaluationError(
                f"Invalid threshold: {name}."
            )

    retrieval = evaluate_retrieval(
        case["expected_relevant_source_ids"],
        case["retrieved_source_ids"],
        k=k,
    )

    answer = evaluate_answer_facts(
        case["answer"],
        case["expected_answer_facts"],
    )

    citations = evaluate_citations(
        case["expected_relevant_source_ids"],
        case["retrieved_source_ids"],
        case["cited_source_ids"],
    )

    abstention_correct = (
        case["should_abstain"]
        == case["actual_abstained"]
    )

    status_applicable = (
        case.get("expected_status") is not None
        and case.get("actual_status") is not None
    )

    status_correct = (
        case["expected_status"] == case["actual_status"]
        if status_applicable
        else None
    )

    checks = {
        "retrieval": (
            retrieval["recall_at_k"]
            >= configured_thresholds["minimum_recall_at_k"]
            if retrieval["applicable"]
            else True
        ),
        "answer_facts": (
            answer["coverage"]
            >= configured_thresholds[
                "minimum_answer_fact_coverage"
            ]
        ),
        "citations": (
            citations["valid"]
            and (
                citations["citation_coverage"] is None
                or citations["citation_coverage"]
                >= configured_thresholds[
                    "minimum_citation_coverage"
                ]
            )
        ),
        "abstention": abstention_correct,
        "status": (
            status_correct
            if status_applicable
            else True
        ),
    }

    return {
        "case_id": case["case_id"],
        "query": case["query"],
        "passed": all(checks.values()),
        "checks": checks,
        "retrieval": retrieval,
        "answer": answer,
        "citations": citations,
        "abstention": {
            "expected": case["should_abstain"],
            "actual": case["actual_abstained"],
            "correct": abstention_correct,
        },
        "status": {
            "applicable": status_applicable,
            "expected": case.get("expected_status"),
            "actual": case.get("actual_status"),
            "correct": status_correct,
        },
    }


def _mean(
    values: list[float],
) -> float | None:

    if not values:
        return None

    return sum(values) / len(values)


def evaluate_dataset(
    cases: list[dict[str, Any]],
    *,
    k: int = DEFAULT_TOP_K,
    thresholds: dict[str, float] | None = None,
) -> dict[str, Any]:

    if not isinstance(cases, list) or not cases:
        raise EvaluationError(
            "Evaluation dataset must contain at least one case."
        )

    case_ids = [
        _validate_string(
            case.get("case_id"),
            "case_id",
        )
        if isinstance(case, dict)
        else None
        for case in cases
    ]

    if len(case_ids) != len(set(case_ids)):
        raise EvaluationError(
            "Evaluation case IDs must be unique."
        )

    results = [
        evaluate_case(
            case,
            k=k,
            thresholds=thresholds,
        )
        for case in cases
    ]

    passed_cases = sum(
        1
        for result in results
        if result["passed"]
    )

    retrieval_results = [
        result["retrieval"]
        for result in results
        if result["retrieval"]["applicable"]
    ]

    answer_results = [
        result["answer"]
        for result in results
        if result["answer"]["applicable"]
    ]

    citation_results = [
        result["citations"]
        for result in results
        if result["citations"]["citation_coverage"] is not None
    ]

    aggregate = {
        "case_count": len(results),
        "passed_cases": passed_cases,
        "failed_cases": len(results) - passed_cases,
        "pass_rate": passed_cases / len(results),
        "retrieval_case_count": len(retrieval_results),
        "answer_case_count": len(answer_results),
        "citation_case_count": len(citation_results),
        "precision_at_k": _mean([
            item["precision_at_k"]
            for item in retrieval_results
        ]),
        "recall_at_k": _mean([
            item["recall_at_k"]
            for item in retrieval_results
        ]),
        "mrr": _mean([
            item["mrr"]
            for item in retrieval_results
        ]),
        "ndcg_at_k": _mean([
            item["ndcg_at_k"]
            for item in retrieval_results
        ]),
        "answer_fact_coverage": _mean([
            item["coverage"]
            for item in answer_results
        ]),
        "citation_precision": _mean([
            item["citation_precision"]
            for item in citation_results
        ]),
        "citation_coverage": _mean([
            item["citation_coverage"]
            for item in citation_results
        ]),
        "abstention_accuracy": (
            sum(
                result["abstention"]["correct"]
                for result in results
            ) / len(results)
        ),
    }

    return {
        "success": True,
        "evaluation_version": "1.0.0",
        "top_k": k,
        "passed": passed_cases == len(results),
        "aggregate": aggregate,
        "cases": results,
    }
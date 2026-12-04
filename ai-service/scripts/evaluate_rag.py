"""Production-ready deterministic RAG evaluation runner."""

from __future__ import annotations

import argparse
import json
import sys

from datetime import datetime, timezone
from pathlib import Path
from typing import Any


PROJECT_ROOT = Path(__file__).resolve().parents[1]

sys.path.insert(
    0,
    str(PROJECT_ROOT),
)

from app.services.rag_evaluation import (
    DEFAULT_THRESHOLDS,
    EvaluationError,
    evaluate_dataset,
)


def load_jsonl(
    dataset_path: Path,
) -> list[dict[str, Any]]:

    if not dataset_path.exists():

        raise FileNotFoundError(
            f"Dataset not found: {dataset_path}"
        )

    cases = []

    with dataset_path.open(
        "r",
        encoding="utf-8",
    ) as file:

        for line_number, line in enumerate(
            file,
            start=1,
        ):

            if not line.strip():
                continue

            try:

                case = json.loads(line)

            except json.JSONDecodeError as error:

                raise EvaluationError(
                    f"Invalid JSON at line {line_number}: "
                    f"{error.msg}"
                ) from error

            if not isinstance(case, dict):

                raise EvaluationError(
                    f"Line {line_number} must contain an object."
                )

            cases.append(case)

    if not cases:

        raise EvaluationError(
            "Dataset contains no evaluation cases."
        )

    return cases


def load_threshold_config(
    threshold_path: Path,
) -> dict[str, Any]:

    if not threshold_path.exists():

        raise FileNotFoundError(
            f"Threshold configuration not found: {threshold_path}"
        )

    try:

        with threshold_path.open(
            "r",
            encoding="utf-8",
        ) as file:

            config = json.load(file)

    except json.JSONDecodeError as error:

        raise EvaluationError(
            f"Invalid threshold JSON: {error.msg}"
        ) from error

    if not isinstance(config, dict):

        raise EvaluationError(
            "Threshold configuration must be an object."
        )

    case_thresholds = config.get(
        "case_thresholds",
        {},
    )

    quality_gates = config.get(
        "quality_gates",
        {},
    )

    if not isinstance(case_thresholds, dict):

        raise EvaluationError(
            "case_thresholds must be an object."
        )

    if not isinstance(quality_gates, dict):

        raise EvaluationError(
            "quality_gates must be an object."
        )

    for section_name, section in (
        ("case_thresholds", case_thresholds),
        ("quality_gates", quality_gates),
    ):

        for name, value in section.items():

            if (
                not isinstance(value, (int, float))
                or isinstance(value, bool)
                or not 0 <= value <= 1
            ):

                raise EvaluationError(
                    f"Invalid threshold {section_name}.{name}"
                )

    allowed_case_thresholds = set(
        DEFAULT_THRESHOLDS
    )

    unknown_case_thresholds = (
        set(case_thresholds)
        - allowed_case_thresholds
    )

    if unknown_case_thresholds:

        raise EvaluationError(
            "Unknown case thresholds: "
            + ", ".join(sorted(unknown_case_thresholds))
        )

    allowed_quality_gates = {
        "minimum_dataset_pass_rate",
        "minimum_recall_at_k",
        "minimum_answer_fact_coverage",
        "minimum_citation_coverage",
        "minimum_abstention_accuracy",
    }

    unknown_quality_gates = (
        set(quality_gates)
        - allowed_quality_gates
    )

    if unknown_quality_gates:

        raise EvaluationError(
            "Unknown quality gates: "
            + ", ".join(sorted(unknown_quality_gates))
        )

    return {
        "case_thresholds": case_thresholds,
        "quality_gates": quality_gates,
    }


def apply_quality_gates(
    report: dict[str, Any],
    quality_gates: dict[str, float],
) -> dict[str, Any]:

    aggregate = report["aggregate"]

    metric_mapping = {
        "minimum_dataset_pass_rate": "pass_rate",
        "minimum_recall_at_k": "recall_at_k",
        "minimum_answer_fact_coverage": "answer_fact_coverage",
        "minimum_citation_coverage": "citation_coverage",
        "minimum_abstention_accuracy": "abstention_accuracy",
    }

    results = {}

    for threshold_name, threshold in quality_gates.items():

        metric_name = metric_mapping[
            threshold_name
        ]

        actual = aggregate.get(
            metric_name
        )

        passed = (
            actual is not None
            and actual >= threshold
        )

        results[threshold_name] = {
            "metric": metric_name,
            "expected_minimum": threshold,
            "actual": actual,
            "passed": passed,
        }

    return {
        "passed": all(
            item["passed"]
            for item in results.values()
        ),
        "checks": results,
    }


def save_report(
    report: dict[str, Any],
    output_path: Path,
) -> None:

    output_path.parent.mkdir(
        parents=True,
        exist_ok=True,
    )

    with output_path.open(
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(
            report,
            file,
            indent=2,
            ensure_ascii=False,
        )


def main() -> int:

    parser = argparse.ArgumentParser(
        description="Production RAG evaluation and quality gates."
    )

    parser.add_argument(
        "--dataset",
        type=Path,
        default=(
            PROJECT_ROOT
            / "evaluation"
            / "rag_golden_dataset.jsonl"
        ),
    )

    parser.add_argument(
        "--thresholds",
        type=Path,
        default=(
            PROJECT_ROOT
            / "evaluation"
            / "rag_thresholds.json"
        ),
    )

    parser.add_argument(
        "--output",
        type=Path,
        default=(
            PROJECT_ROOT
            / "evaluation"
            / "reports"
            / "rag-evaluation-report.json"
        ),
    )

    parser.add_argument(
        "--k",
        type=int,
        default=5,
    )

    args = parser.parse_args()

    if args.k < 1:

        parser.error(
            "--k must be a positive integer."
        )

    try:

        cases = load_jsonl(
            args.dataset
        )

        config = load_threshold_config(
            args.thresholds
        )

        report = evaluate_dataset(
            cases,
            k=args.k,
            thresholds=config["case_thresholds"],
        )

        quality_gate_result = apply_quality_gates(
            report,
            config["quality_gates"],
        )

        report["quality_gates"] = quality_gate_result

        report["passed"] = (
            report["passed"]
            and quality_gate_result["passed"]
        )

        report["metadata"] = {
            "dataset": str(args.dataset),
            "thresholds": str(args.thresholds),
            "generated_at": datetime.now(
                timezone.utc
            ).isoformat(),
            "evaluation_mode": "deterministic",
        }

        save_report(
            report,
            args.output,
        )

        aggregate = report["aggregate"]

        print("\n========================================")
        print("          RAG EVALUATION REPORT")
        print("========================================")

        print(
            f"Dataset cases       : {aggregate['case_count']}"
        )

        print(
            f"Passed cases        : {aggregate['passed_cases']}"
        )

        print(
            f"Failed cases        : {aggregate['failed_cases']}"
        )

        print(
            f"Dataset pass rate   : {aggregate['pass_rate']:.2%}"
        )

        print(
            f"Precision@{args.k}       : {aggregate['precision_at_k']}"
        )

        print(
            f"Recall@{args.k}          : {aggregate['recall_at_k']}"
        )

        print(
            f"MRR                 : {aggregate['mrr']}"
        )

        print(
            f"nDCG@{args.k}           : {aggregate['ndcg_at_k']}"
        )

        print(
            f"Answer fact coverage: {aggregate['answer_fact_coverage']}"
        )

        print(
            f"Citation coverage   : {aggregate['citation_coverage']}"
        )

        print(
            f"Abstention accuracy : {aggregate['abstention_accuracy']}"
        )

        print("\nQUALITY GATES")

        for name, check in quality_gate_result["checks"].items():

            status = (
                "PASS"
                if check["passed"]
                else "FAIL"
            )

            print(
                f"{status:5} | {name} | "
                f"actual={check['actual']} | "
                f"minimum={check['expected_minimum']}"
            )

        print("\nFINAL RESULT")

        print(
            "PASSED"
            if report["passed"]
            else "FAILED"
        )

        print(
            f"\nReport saved: {args.output}"
        )

        print("========================================\n")

        return 0 if report["passed"] else 1

    except (
        EvaluationError,
        FileNotFoundError,
        OSError,
    ) as error:

        print(
            f"Evaluation failed: {error}",
            file=sys.stderr,
        )

        return 2


if __name__ == "__main__":

    raise SystemExit(
        main()
    )
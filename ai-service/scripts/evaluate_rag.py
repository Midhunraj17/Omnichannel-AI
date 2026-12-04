"""Command-line runner for deterministic RAG evaluation."""

from __future__ import annotations

import argparse
import json
import sys

from datetime import datetime, timezone
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[1]

sys.path.insert(
    0,
    str(PROJECT_ROOT),
)

from app.services.rag_evaluation import (
    EvaluationError,
    evaluate_dataset,
)


def load_dataset(
    dataset_path: Path,
) -> list[dict]:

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

                case = json.loads(
                    line
                )

            except json.JSONDecodeError as error:

                raise EvaluationError(
                    f"Invalid JSON at line {line_number}: "
                    f"{error.msg}"
                ) from error

            if not isinstance(case, dict):

                raise EvaluationError(
                    f"Line {line_number} must contain a JSON object."
                )

            cases.append(
                case
            )

    if not cases:

        raise EvaluationError(
            "Dataset contains no evaluation cases."
        )

    return cases


def save_report(
    report: dict,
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
        description=(
            "Run deterministic RAG pipeline evaluation."
        )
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

        cases = load_dataset(
            args.dataset
        )

        report = evaluate_dataset(
            cases,
            k=args.k,
        )

        report["metadata"] = {
            "dataset": str(
                args.dataset
            ),
            "generated_at": datetime.now(
                timezone.utc
            ).isoformat(),
        }

        save_report(
            report,
            args.output,
        )

        aggregate = report["aggregate"]

        print("\n========== RAG EVALUATION ==========")

        print(
            f"Dataset cases : {aggregate['case_count']}"
        )

        print(
            f"Passed        : {aggregate['passed_cases']}"
        )

        print(
            f"Failed        : {aggregate['failed_cases']}"
        )

        print(
            f"Pass rate     : {aggregate['pass_rate']:.2%}"
        )

        print(
            f"Precision@{args.k} : "
            f"{aggregate['precision_at_k']}"
        )

        print(
            f"Recall@{args.k}    : "
            f"{aggregate['recall_at_k']}"
        )

        print(
            f"MRR           : {aggregate['mrr']}"
        )

        print(
            f"nDCG@{args.k}     : "
            f"{aggregate['ndcg_at_k']}"
        )

        print(
            f"Answer coverage: "
            f"{aggregate['answer_fact_coverage']}"
        )

        print(
            f"Citation coverage: "
            f"{aggregate['citation_coverage']}"
        )

        print(
            f"\nReport saved to: {args.output}"
        )

        print("====================================\n")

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
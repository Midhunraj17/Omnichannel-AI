"""Tests for RAG evaluation CLI and quality gates."""

import json

from pathlib import Path

from app.services.rag_evaluation import (
    evaluate_dataset,
)

from scripts.evaluate_rag import (
    apply_quality_gates,
    load_jsonl,
    load_threshold_config,
    main,
)


def make_case():

    return {
        "case_id": "CLI-001",
        "query": "What is the refund period?",
        "expected_relevant_source_ids": ["refund-01"],
        "retrieved_source_ids": ["refund-01"],
        "answer": "Refunds are available within seven days.",
        "expected_answer_facts": [
            "refunds are available within seven days",
        ],
        "cited_source_ids": ["refund-01"],
        "should_abstain": False,
        "actual_abstained": False,
        "expected_status": "response_generated",
        "actual_status": "response_generated",
    }


def test_load_jsonl_dataset(tmp_path):

    dataset = tmp_path / "dataset.jsonl"

    dataset.write_text(
        json.dumps(make_case()) + "\n",
        encoding="utf-8",
    )

    cases = load_jsonl(dataset)

    assert len(cases) == 1

    assert cases[0]["case_id"] == "CLI-001"


def test_threshold_configuration_loads():

    root = Path(__file__).resolve().parents[1]

    config = load_threshold_config(
        root / "evaluation" / "rag_thresholds.json"
    )

    assert config["case_thresholds"]["minimum_recall_at_k"] == 0.8

    assert config["quality_gates"]["minimum_dataset_pass_rate"] == 1.0


def test_quality_gates_pass_for_perfect_dataset():

    report = evaluate_dataset([
        make_case(),
    ])

    gates = apply_quality_gates(
        report,
        {
            "minimum_dataset_pass_rate": 1.0,
            "minimum_recall_at_k": 1.0,
            "minimum_answer_fact_coverage": 1.0,
            "minimum_citation_coverage": 1.0,
            "minimum_abstention_accuracy": 1.0,
        },
    )

    assert gates["passed"] is True


def test_quality_gates_fail_for_low_recall():

    case = make_case()

    case["retrieved_source_ids"] = [
        "unrelated-document",
    ]

    report = evaluate_dataset([
        case,
    ])

    gates = apply_quality_gates(
        report,
        {
            "minimum_recall_at_k": 0.85,
        },
    )

    assert gates["passed"] is False


def test_quality_gate_fails_when_metric_is_not_applicable():

    case = make_case()

    case["expected_relevant_source_ids"] = []

    report = evaluate_dataset([
        case,
    ])

    gates = apply_quality_gates(
        report,
        {
            "minimum_recall_at_k": 0.85,
        },
    )

    assert gates["passed"] is False


def test_cli_writes_evaluation_report(
    tmp_path,
    monkeypatch,
):

    dataset = tmp_path / "dataset.jsonl"

    thresholds = tmp_path / "thresholds.json"

    output = tmp_path / "reports" / "report.json"

    dataset.write_text(
        json.dumps(make_case()) + "\n",
        encoding="utf-8",
    )

    thresholds.write_text(
        json.dumps({
            "case_thresholds": {
                "minimum_recall_at_k": 0.8,
                "minimum_answer_fact_coverage": 0.8,
                "minimum_citation_coverage": 1.0,
            },
            "quality_gates": {
                "minimum_dataset_pass_rate": 1.0,
                "minimum_recall_at_k": 0.8,
                "minimum_answer_fact_coverage": 0.8,
                "minimum_citation_coverage": 1.0,
                "minimum_abstention_accuracy": 1.0,
            },
        }),
        encoding="utf-8",
    )

    monkeypatch.setattr(
        "sys.argv",
        [
            "evaluate_rag.py",
            "--dataset",
            str(dataset),
            "--thresholds",
            str(thresholds),
            "--output",
            str(output),
        ],
    )

    exit_code = main()

    assert exit_code == 0

    assert output.exists()

    report = json.loads(
        output.read_text(
            encoding="utf-8",
        )
    )

    assert report["passed"] is True

    assert report["aggregate"]["case_count"] == 1

    assert report["quality_gates"]["passed"] is True


def test_cli_returns_failure_when_quality_gate_fails(
    tmp_path,
    monkeypatch,
):

    dataset = tmp_path / "dataset.jsonl"

    thresholds = tmp_path / "thresholds.json"

    output = tmp_path / "report.json"

    case = make_case()

    case["retrieved_source_ids"] = [
        "unrelated-document",
    ]

    dataset.write_text(
        json.dumps(case) + "\n",
        encoding="utf-8",
    )

    thresholds.write_text(
        json.dumps({
            "case_thresholds": {},
            "quality_gates": {
                "minimum_recall_at_k": 0.85,
            },
        }),
        encoding="utf-8",
    )

    monkeypatch.setattr(
        "sys.argv",
        [
            "evaluate_rag.py",
            "--dataset",
            str(dataset),
            "--thresholds",
            str(thresholds),
            "--output",
            str(output),
        ],
    )

    exit_code = main()

    assert exit_code == 1

    report = json.loads(
        output.read_text(
            encoding="utf-8",
        )
    )

    assert report["passed"] is False


def test_invalid_threshold_configuration_is_rejected(
    tmp_path,
):

    thresholds = tmp_path / "invalid.json"

    thresholds.write_text(
        json.dumps({
            "case_thresholds": {
                "unknown_threshold": 0.5,
            },
            "quality_gates": {},
        }),
        encoding="utf-8",
    )

    import pytest

    from app.services.rag_evaluation import EvaluationError

    with pytest.raises(EvaluationError):

        load_threshold_config(thresholds)
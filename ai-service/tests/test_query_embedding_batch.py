from types import SimpleNamespace

import pytest

from app.services import query_embedding_service as service


class FakeCohereClient:
    def __init__(self, vectors):
        self.vectors = vectors
        self.kwargs = None

    def embed(self, **kwargs):
        self.kwargs = kwargs
        return SimpleNamespace(
            embeddings=SimpleNamespace(float=self.vectors)
        )


def test_batch_embedding_uses_one_search_query_request(monkeypatch):
    fake = FakeCohereClient([[0.1] * 1024, [0.2] * 1024])
    monkeypatch.setattr(service, "cohere_client", fake)

    result = service.generate_query_embeddings([
        "refund policy",
        "refund reimbursement money back",
    ])

    assert len(result) == 2
    assert all(len(vector) == 1024 for vector in result)
    assert fake.kwargs["input_type"] == "search_query"
    assert fake.kwargs["texts"] == [
        "refund policy",
        "refund reimbursement money back",
    ]


def test_batch_embedding_rejects_mismatched_vector_count(monkeypatch):
    fake = FakeCohereClient([[0.1] * 1024])
    monkeypatch.setattr(service, "cohere_client", fake)

    with pytest.raises(RuntimeError, match="count"):
        service.generate_query_embeddings([
            "refund policy",
            "refund reimbursement",
        ])


def test_batch_embedding_rejects_more_than_three_queries():
    with pytest.raises(ValueError, match="At most"):
        service.generate_query_embeddings([
            "one", "two", "three", "four",
        ])


def test_single_embedding_api_remains_compatible(monkeypatch):
    fake = FakeCohereClient([[0.1] * 1024])
    monkeypatch.setattr(service, "cohere_client", fake)

    result = service.generate_query_embedding("refund policy")

    assert len(result) == 1024
    assert fake.kwargs["texts"] == ["refund policy"]

"""Query embedding generation with TTL/LRU caching."""

from __future__ import annotations

import math

from app.core.config import settings
from app.services.cohere_client import cohere_client
from app.services.query_embedding_cache import (
    query_embedding_cache,
)
from app.services.query_preprocessing import preprocess_query


MAX_BATCH_QUERIES = 3
EMBEDDING_INPUT_TYPE = "search_query"
CACHE_KEY_VERSION = "1.0.1"


def _build_cache_key(
    normalized_query: str,
) -> tuple:
    """
    Build a cache key containing all embedding-relevant
    configuration and the actual provider-client object.

    Holding the client object in the key prevents Python object-ID
    reuse from causing collisions between different clients.
    """

    return (
        CACHE_KEY_VERSION,
        settings.COHERE_EMBED_MODEL,
        int(settings.COHERE_EMBED_DIMENSION),
        EMBEDDING_INPUT_TYPE,
        cohere_client,
        normalized_query,
    )


def _validate_embedding_vector(
    vector,
    expected_dimension: int,
) -> list[float]:
    """Validate and normalize a provider embedding vector."""

    try:
        normalized = [
            float(value)
            for value in vector
        ]

    except (TypeError, ValueError) as error:
        raise RuntimeError(
            "Invalid embedding response."
        ) from error

    if len(normalized) != expected_dimension:
        raise RuntimeError(
            "Embedding dimension mismatch. "
            f"Expected {expected_dimension}, "
            f"received {len(normalized)}."
        )

    if not all(
        math.isfinite(value)
        for value in normalized
    ):
        raise RuntimeError(
            "Embedding contains non-finite numeric values."
        )

    return normalized


def generate_query_embeddings(
    queries: list[str],
) -> list[list[float]]:
    """
    Generate embeddings for a bounded batch of query variants.

    Cache hits are returned immediately.
    Only missing queries are submitted to Cohere.
    """

    if not isinstance(queries, list) or not queries:
        raise ValueError(
            "At least one query is required."
        )

    if len(queries) > MAX_BATCH_QUERIES:
        raise ValueError(
            f"At most {MAX_BATCH_QUERIES} query variants are permitted."
        )

    normalized_queries = []

    for query in queries:
        if not isinstance(query, str):
            raise ValueError(
                "Every query must be a string."
            )

        normalized_queries.append(
            preprocess_query(query)["normalized_query"]
        )

    expected_dimension = int(
        settings.COHERE_EMBED_DIMENSION
    )

    results: list[list[float] | None] = [
        None for _ in normalized_queries
    ]

    missing_queries = []
    missing_keys = []
    missing_positions = []

    for index, normalized_query in enumerate(
        normalized_queries
    ):
        cache_key = _build_cache_key(
            normalized_query
        )

        cached_vector = query_embedding_cache.get(
            cache_key
        )

        if cached_vector is not None:
            results[index] = cached_vector
        else:
            missing_queries.append(
                normalized_query
            )

            missing_keys.append(
                cache_key
            )

            missing_positions.append(
                index
            )

    if missing_queries:
        response = cohere_client.embed(
            model=settings.COHERE_EMBED_MODEL,
            texts=missing_queries,
            input_type=EMBEDDING_INPUT_TYPE,
            embedding_types=["float"],
            output_dimension=expected_dimension,
        )

        try:
            raw_vectors = response.embeddings.float

            if len(raw_vectors) != len(missing_queries):
                raise RuntimeError(
                    "Embedding count does not match query count."
                )

        except (
            AttributeError,
            IndexError,
            TypeError,
            ValueError,
        ) as error:
            raise RuntimeError(
                "Invalid embedding response."
            ) from error

        validated_vectors = [
            _validate_embedding_vector(
                vector,
                expected_dimension,
            )
            for vector in raw_vectors
        ]

        # Cache only after every returned vector passes validation.
        for key, position, vector in zip(
            missing_keys,
            missing_positions,
            validated_vectors,
        ):
            query_embedding_cache.set(
                key,
                vector,
            )

            results[position] = list(vector)

    if any(
        vector is None
        for vector in results
    ):
        raise RuntimeError(
            "Failed to resolve all query embeddings."
        )

    return [
        list(vector)
        for vector in results
    ]


def generate_query_embedding(
    query: str,
) -> list[float]:
    """Generate one query embedding."""

    if not isinstance(query, str):
        raise ValueError(
            "Query must be a string."
        )

    return generate_query_embeddings(
        [query]
    )[0]


def get_query_embedding_cache_stats() -> dict:
    """Return query embedding cache statistics."""

    return query_embedding_cache.get_stats()


def clear_query_embedding_cache() -> None:
    """Clear cached embeddings and reset cache statistics."""

    query_embedding_cache.clear()

import math

from app.core.config import settings
from app.services.cohere_client import cohere_client
from app.services.query_preprocessing import preprocess_query


MAX_BATCH_QUERIES = 3


def generate_query_embeddings(queries: list[str]) -> list[list[float]]:
    if not isinstance(queries, list) or not queries:
        raise ValueError("At least one query is required.")

    if len(queries) > MAX_BATCH_QUERIES:
        raise ValueError(
            f"At most {MAX_BATCH_QUERIES} query variants are permitted."
        )

    normalized_queries = []
    for query in queries:
        if not isinstance(query, str):
            raise ValueError("Every query must be a string.")
        normalized_queries.append(
            preprocess_query(query)["normalized_query"]
        )

    response = cohere_client.embed(
        model=settings.COHERE_EMBED_MODEL,
        texts=normalized_queries,
        input_type="search_query",
        embedding_types=["float"],
        output_dimension=settings.COHERE_EMBED_DIMENSION,
    )

    try:
        raw_vectors = response.embeddings.float
        if len(raw_vectors) != len(normalized_queries):
            raise RuntimeError("Embedding count does not match query count.")

        vectors = [
            [float(value) for value in vector]
            for vector in raw_vectors
        ]
    except (AttributeError, IndexError, TypeError, ValueError) as error:
        raise RuntimeError("Invalid embedding response.") from error

    expected_dimension = int(settings.COHERE_EMBED_DIMENSION)
    for vector in vectors:
        if len(vector) != expected_dimension:
            raise RuntimeError(
                "Embedding dimension mismatch. "
                f"Expected {expected_dimension}, received {len(vector)}."
            )
        if not all(math.isfinite(value) for value in vector):
            raise RuntimeError(
                "Embedding contains non-finite numeric values."
            )

    return vectors


def generate_query_embedding(query: str) -> list[float]:
    if not isinstance(query, str):
        raise ValueError("Query must be a string.")
    return generate_query_embeddings([query])[0]

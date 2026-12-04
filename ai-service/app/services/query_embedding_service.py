import math

from app.core.config import settings
from app.services.cohere_client import cohere_client
from app.services.query_preprocessing import preprocess_query


def generate_query_embedding(query: str) -> list[float]:
    if not isinstance(query, str):
        raise ValueError("Query must be a string.")

    preprocessing = preprocess_query(query)
    normalized_query = preprocessing["normalized_query"]

    response = cohere_client.embed(
        model=settings.COHERE_EMBED_MODEL,
        texts=[normalized_query],
        input_type="search_query",
        embedding_types=["float"],
        output_dimension=settings.COHERE_EMBED_DIMENSION,
    )

    try:
        vector = [
            float(value)
            for value in response.embeddings.float[0]
        ]
    except (
        AttributeError,
        IndexError,
        TypeError,
        ValueError,
    ) as error:
        raise RuntimeError("Invalid embedding response.") from error

    expected_dimension = int(settings.COHERE_EMBED_DIMENSION)
    if len(vector) != expected_dimension:
        raise RuntimeError(
            f"Embedding dimension mismatch. "
            f"Expected {expected_dimension}, received {len(vector)}."
        )

    if not all(math.isfinite(value) for value in vector):
        raise RuntimeError(
            "Embedding contains non-finite numeric values."
        )

    return vector

"""Tests for query embedding TTL/LRU caching."""

import time

import pytest

from app.services.query_embedding_cache import (
    QueryEmbeddingCache,
)


def test_cache_stores_and_returns_embedding():

    cache = QueryEmbeddingCache()

    cache.set(
        ("query",),
        [0.1, 0.2, 0.3],
    )

    assert cache.get(
        ("query",)
    ) == [0.1, 0.2, 0.3]


def test_cache_returns_defensive_copy():

    cache = QueryEmbeddingCache()

    original = [0.1, 0.2, 0.3]

    cache.set(
        ("query",),
        original,
    )

    original[0] = 9.9

    result = cache.get(
        ("query",)
    )

    assert result == [0.1, 0.2, 0.3]

    result[0] = 8.8

    assert cache.get(
        ("query",)
    ) == [0.1, 0.2, 0.3]


def test_cache_miss_returns_none():

    cache = QueryEmbeddingCache()

    assert cache.get(
        ("missing",)
    ) is None


def test_expired_entry_is_removed():

    cache = QueryEmbeddingCache(
        ttl_seconds=0.05,
    )

    cache.set(
        ("query",),
        [0.1, 0.2],
    )

    time.sleep(0.08)

    assert cache.get(
        ("query",)
    ) is None

    stats = cache.get_stats()

    assert stats["expirations"] == 1


def test_lru_eviction_removes_least_recently_used():

    cache = QueryEmbeddingCache(
        max_entries=2,
    )

    cache.set(
        ("first",),
        [0.1],
    )

    cache.set(
        ("second",),
        [0.2],
    )

    # Make the first entry most recently used.
    assert cache.get(
        ("first",)
    ) == [0.1]

    cache.set(
        ("third",),
        [0.3],
    )

    assert cache.get(
        ("second",)
    ) is None

    assert cache.get(
        ("first",)
    ) == [0.1]

    assert cache.get(
        ("third",)
    ) == [0.3]

    assert cache.get_stats()["evictions"] == 1


def test_cache_never_exceeds_maximum_capacity():

    cache = QueryEmbeddingCache(
        max_entries=3,
    )

    for index in range(10):

        cache.set(
            (str(index),),
            [float(index)],
        )

    assert cache.get_stats()["entry_count"] == 3


def test_cache_statistics_are_correct():

    cache = QueryEmbeddingCache()

    cache.set(
        ("query",),
        [0.1],
    )

    cache.get(
        ("query",)
    )

    cache.get(
        ("missing",)
    )

    stats = cache.get_stats()

    assert stats["hits"] == 1
    assert stats["misses"] == 1
    assert stats["total_requests"] == 2
    assert stats["hit_rate"] == 0.5


def test_clear_resets_entries_and_statistics():

    cache = QueryEmbeddingCache()

    cache.set(
        ("query",),
        [0.1],
    )

    cache.get(
        ("query",)
    )

    cache.clear()

    stats = cache.get_stats()

    assert stats["entry_count"] == 0
    assert stats["hits"] == 0
    assert stats["misses"] == 0
    assert stats["total_requests"] == 0


@pytest.mark.parametrize(
    "kwargs",
    [
        {"ttl_seconds": 0},
        {"ttl_seconds": -1},
        {"max_entries": 0},
        {"max_entries": -1},
        {"max_entries": True},
    ],
)
def test_invalid_cache_configuration_is_rejected(kwargs):

    with pytest.raises(ValueError):

        QueryEmbeddingCache(**kwargs)


def test_cache_rejects_non_list_embeddings():

    cache = QueryEmbeddingCache()

    with pytest.raises(ValueError):

        cache.set(
            ("query",),
            (0.1, 0.2),
        )
"""Thread-safe TTL/LRU cache for query embeddings."""

from __future__ import annotations

import threading
import time

from collections import OrderedDict
from typing import Any


DEFAULT_CACHE_TTL_SECONDS = 900
DEFAULT_CACHE_MAX_ENTRIES = 512


class QueryEmbeddingCache:
    """
    Bounded, thread-safe TTL/LRU cache.

    Cached values are copied on both read and write so callers
    cannot mutate the internal cache accidentally.
    """

    def __init__(
        self,
        *,
        ttl_seconds: float = DEFAULT_CACHE_TTL_SECONDS,
        max_entries: int = DEFAULT_CACHE_MAX_ENTRIES,
    ) -> None:

        if (
            not isinstance(ttl_seconds, (int, float))
            or isinstance(ttl_seconds, bool)
            or ttl_seconds <= 0
        ):
            raise ValueError(
                "ttl_seconds must be greater than zero."
            )

        if (
            not isinstance(max_entries, int)
            or isinstance(max_entries, bool)
            or max_entries < 1
        ):
            raise ValueError(
                "max_entries must be a positive integer."
            )

        self.ttl_seconds = float(ttl_seconds)
        self.max_entries = max_entries

        self._entries: OrderedDict[
            tuple[Any, ...],
            tuple[float, list[float]],
        ] = OrderedDict()

        self._lock = threading.RLock()

        self._hits = 0
        self._misses = 0
        self._evictions = 0
        self._expirations = 0

    def get(
        self,
        key: tuple[Any, ...],
    ) -> list[float] | None:

        now = time.monotonic()

        with self._lock:

            entry = self._entries.get(key)

            if entry is None:
                self._misses += 1
                return None

            expires_at, vector = entry

            if now >= expires_at:

                del self._entries[key]

                self._misses += 1
                self._expirations += 1

                return None

            self._entries.move_to_end(key)

            self._hits += 1

            return list(vector)

    def set(
        self,
        key: tuple[Any, ...],
        vector: list[float],
    ) -> None:

        if not isinstance(vector, list):
            raise ValueError(
                "Cached embedding must be a list."
            )

        now = time.monotonic()

        with self._lock:

            self._remove_expired_entries(now)

            self._entries[key] = (
                now + self.ttl_seconds,
                list(vector),
            )

            self._entries.move_to_end(key)

            while len(self._entries) > self.max_entries:

                self._entries.popitem(last=False)

                self._evictions += 1

    def _remove_expired_entries(
        self,
        now: float,
    ) -> None:

        expired_keys = [
            key
            for key, (expires_at, _) in self._entries.items()
            if now >= expires_at
        ]

        for key in expired_keys:

            del self._entries[key]

            self._expirations += 1

    def clear(self) -> None:

        with self._lock:

            self._entries.clear()

            self._hits = 0
            self._misses = 0
            self._evictions = 0
            self._expirations = 0

    def get_stats(self) -> dict[str, Any]:

        with self._lock:

            now = time.monotonic()

            self._remove_expired_entries(now)

            total_requests = (
                self._hits + self._misses
            )

            hit_rate = (
                self._hits / total_requests
                if total_requests
                else 0.0
            )

            return {
                "cache_name": "query_embedding",
                "enabled": True,
                "entry_count": len(self._entries),
                "max_entries": self.max_entries,
                "ttl_seconds": self.ttl_seconds,
                "hits": self._hits,
                "misses": self._misses,
                "evictions": self._evictions,
                "expirations": self._expirations,
                "total_requests": total_requests,
                "hit_rate": round(hit_rate, 4),
                "miss_rate": round(
                    1.0 - hit_rate
                    if total_requests
                    else 0.0,
                    4,
                ),
            }


query_embedding_cache = QueryEmbeddingCache()
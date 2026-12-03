"""A deterministic stand-in for the embedding model of whole-book search (no download, no ONNX)."""

from __future__ import annotations

import hashlib
import threading

import numpy as np

from twinlex import book_index as bi

DIM = 64


class FakeEmbedder:
    """Bag of hashed words, L2-normalized: identical texts score 1, texts with no shared word score 0. `on_batch(n)` runs after the
    n-th passage batch (a test can slow the build down or count batches)."""

    model_id = "fake-v1"

    def __init__(self, on_batch=None):
        self.batches: list[list[str]] = []
        self.on_batch = on_batch
        self.lock = threading.Lock()

    def embed(self, texts: list[str], kind: str) -> np.ndarray:
        if kind == "passage":
            with self.lock:
                self.batches.append(list(texts))
            if self.on_batch:
                self.on_batch(len(self.batches))
        out = np.zeros((len(texts), DIM), dtype=np.float32)
        for row, text in enumerate(texts):
            for word in bi.words(text):
                out[row, int(hashlib.md5(word.encode()).hexdigest(), 16) % DIM] += 1.0
        return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)

    @property
    def embedded(self) -> int:
        return sum(len(b) for b in self.batches)

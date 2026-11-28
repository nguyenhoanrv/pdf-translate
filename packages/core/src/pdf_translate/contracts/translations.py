# generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr
from typing import Annotated, Literal


class MemoryItem(BaseModel):
    model_config = ConfigDict(
        extra="allow",
    )
    src: StrictStr
    """
    Source text as received, stripped.
    """
    out: StrictStr
    """
    Final translation (after review and guards).
    """


class TranslationMemoryFile(BaseModel):
    """
    `<out>/translations.json`, the translation memory (`memory.TranslationMemory.save`): source text the proxy received to its final translation. Written by the core (atomic, compact); read by the core (`load`: whole file refused on another version, model or source language; items that are not two strings are dropped one by one) and by Rust (`load_rebuild_baseline`, read only: `version` 1, then `out` of each item, other items dropped).
    """

    model_config = ConfigDict(
        extra="allow",
    )
    version: Annotated[StrictInt, Field(ge=0)]
    """
    Always 1.
    """
    model: StrictStr | None
    """
    Always written: model that produced the translations; may be null.
    """
    source_lang: Literal["en", "ja"] | None = None
    """
    Always written since 2026-11-27; missing before (then English).
    """
    items: dict[str, MemoryItem]
    """
    `source_key` to its entry.
    """

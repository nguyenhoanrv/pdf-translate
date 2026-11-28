# generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.

from __future__ import annotations

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    RootModel,
    StrictBool,
    StrictFloat,
    StrictInt,
    StrictStr,
)
from typing import Annotated, Literal


class ReviewEntry(BaseModel):
    """
    An edit of the review pass that was kept (`changed`, also the verbatim reference entries and the Japanese output repairs) or rejected by the guard (`rejected`). Keys in the order the core writes them; `run_id` comes last.
    """

    model_config = ConfigDict(
        extra="allow",
    )
    ts: StrictFloat | None = None
    """
    Always written: Unix time (seconds, fractional).
    """
    status: Literal["changed", "rejected"]
    reason: StrictStr | None = None
    """
    May be absent: why the guard rejected it, or what was changed without the reviewer (reference kept verbatim, Japanese repairs).
    """
    source_key: StrictStr
    """
    Joins the paragraph in `paragraphs.json`.
    """
    draft: StrictStr | None = None
    """
    Always written: the draft translation.
    """
    final: StrictStr | None = None
    """
    `changed` only: the translation that was used.
    """
    edited: StrictStr | None = None
    """
    `rejected` only: the reviewer's text that was rejected.
    """
    src_chars: Annotated[StrictInt | None, Field(ge=0)] = None
    """
    May be absent: length of the source text.
    """
    run_id: StrictStr
    """
    Always written since 2026-11-24; older lines have none and are ignored by Rust.
    """


class ReviewItemOutcome(BaseModel):
    model_config = ConfigDict(
        extra="allow",
    )
    src_chars: Annotated[StrictInt, Field(ge=0)]
    has_digit: StrictBool
    changed: StrictBool


class ReviewItems(BaseModel):
    """
    The outcome of every paragraph of one reviewed batch, including unchanged ones.
    """

    model_config = ConfigDict(
        extra="allow",
    )
    ts: StrictFloat | None = None
    """
    Always written.
    """
    status: Literal["items"]
    items: list[ReviewItemOutcome]
    run_id: StrictStr | None = None
    """
    Always written since 2026-11-24.
    """


class ReviewLine(RootModel[ReviewEntry | ReviewItems]):
    root: Annotated[ReviewEntry | ReviewItems, Field(title="ReviewLine")]
    """
    One line of `<out>/review.jsonl`, the review-pass log (`review.ProxyState.log`): only appended to (append and rebuild add to the old log; a new plain translation keeps only the lines of its `run_ids`). Two kinds of line: an edit kept or rejected (`changed`, `rejected`) and the per-batch outcome (`items`). Rust (`parse_review`) reads only the first kind, line by line, and skips every other line (broken, `items`, or without `run_id`).
    """

"""Reads and writes the intermediate files through the types generated from the schema (`twinlex.contracts`, generated from
`packages/contracts/schema/`).

The generated code only describes the shape; how to handle broken data is still up to each reader. This module is the only place
joining the two:

  dump(model, indent)          JSON string of a validated model, for the core files written through a model (see below)
  valid(tp, value)             whether `value` matches type `tp` (a model, RootModel or any type), without raising
  field_valid(model, name, v)  whether `v` matches the type and constraints of field `name` in `model`

Readers validate each entry (or each field they use) rather than the whole file with one model: a broken entry is dropped with a
reason as before, and a field the core does not use does not get the entry dropped (for example `src_text` of `overrides.json`).
A missing field is validated as `None`, so an "optional" field (type `X | None`) passes while a required field fails.

`dump` keeps the bytes identical only when the model can hold the data: key order is the declaration order in the schema (unknown
keys go last), missing keys stay missing (`exclude_unset`), null stays null, but an integer in a float field becomes `x.0`, and data
of the wrong shape makes `model_validate` raise. That is why only `translations.json` and `glossary-user.applied.json` are written
through here. The other files are built as plain dicts as before, and tests check their shape with these same models:
  - `runs.jsonl`, the `--progress-json` stream: `cost_usd` is the integer `0` while no LLM call has been made;
  - `assist` stdout events: AG-UI events built with `ag-ui-protocol` models, and `cost_usd` in `RUN_FINISHED.result.usage` is the
    number the provider reports (`usage.cost`), possibly an integer;
  - `review.jsonl`: the `proxy` command writes a null `run_id`;
  - `paragraphs.json`: an append carries over the old map's paragraphs unchanged; validating on write would let an odd paragraph in
    the old map break the append.

`result.json` and `done.result` of the `--progress-json` stream go through `RunResult` (model `contracts.result.TranslateResult`) and
`result_data`/`dump_result` below, not through `dump`: the file's key order follows each run path, not the schema.
"""

from __future__ import annotations

import functools
import json
from collections.abc import Mapping
from typing import Any

from pydantic import BaseModel, PrivateAttr, TypeAdapter, ValidationError

from .contracts.result import TranslateResult


def dump(model: BaseModel, indent: int | None = None) -> str:
    """JSON of `model` like `json.dumps(..., ensure_ascii=False, indent=indent)` of the original dict: keys in declaration order,
    keys never set are missing."""
    return json.dumps(
        model.model_dump(mode="json", exclude_unset=True),
        ensure_ascii=False,
        indent=indent,
    )


@functools.cache
def _adapter(tp: Any) -> TypeAdapter:
    return TypeAdapter(tp)


@functools.cache
def _field_adapter(model: type[BaseModel], name: str) -> TypeAdapter:
    return TypeAdapter(model.model_fields[name].rebuild_annotation())  # keeps the field's constraints (Strict, ge, max_length...)


def valid(tp: Any, value: object) -> bool:
    try:
        _adapter(tp).validate_python(value)
    except ValidationError:
        return False
    return True


def field_valid(model: type[BaseModel], name: str, value: object) -> bool:
    try:
        _field_adapter(model, name).validate_python(value)
    except ValidationError:
        return False
    return True


class RunResult(TranslateResult):
    """A run's `result.json` while the core is building it: the steps set each field by its schema name.

    The model validates and converts nothing (built with `model_construct`, attributes set without validation), so the file and the
    `done` event keep exactly the bytes they had when `result` was a dict:
      - key order is the order of first assignment (`_order`), as with a dict: reassigning keeps the old position, `discard` then
        reassigning puts it last;
      - an unset key is missing, setting `None` gives null;
      - numbers keep the writer's type: `cost_usd` is the integer `0` when no LLM call was made, the model would turn it into `0.0`;
      - nested values (proxy counters, contents and figure-label reports, usage, segments, first_run...) are dicts and lists built by
        the writer and kept as the same objects: `timing` is `RunContext.timing` itself, and steps keep writing into it after it is
        assigned; `first_run`, `segments` may be copied from the old result.json with that file's key order. That is why the types of
        these fields are redeclared below as dict/list (the generated model declares nested models, which would reorder keys and
        coerce numbers).
    The shape is still the schema's: tests check the output with `TranslateResult`. A result read back from disk (`old`) is still a dict.
    """

    # The real type of the value held (see the docstring), narrower than the parent's nested model in a way pyright does not accept,
    # hence an ignore on each line
    timing: dict[str, float] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    image_pages: list[int] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    glossary_usage: dict[str, Any] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    override_rejected: list[dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    proxy_stats: dict[str, int] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    toc: dict[str, Any] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    figures: dict[str, Any] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    layout_warnings: list[dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    image_untranslated: list[dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    image_unchanged: list[dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    usage: dict[str, dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    segments: list[dict[str, Any]] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]
    first_run: dict[str, Any] | None = None  # pyright: ignore[reportIncompatibleVariableOverride]

    _order: list[str] = PrivateAttr(default_factory=list)

    @classmethod
    def from_data(cls, data: Mapping[str, Any]) -> RunResult:
        """A RunResult carrying exactly the keys, order and values of `data` (a freshly built dict, or result.json read from disk);
        keys outside the schema become extra fields (`extra='allow'`)."""
        result = cls.model_construct(**data)
        result._order = list(data)
        return result

    def __setattr__(self, name: str, value: Any) -> None:
        super().__setattr__(name, value)
        if not name.startswith("_") and name not in self._order:
            self._order.append(name)

    def __contains__(self, name: object) -> bool:
        """Whether key `name` is in the file (it was set, even to `None`)."""
        return name in self._order

    def discard(self, name: str) -> None:
        """Removes key `name` from the file (like `dict.pop(name, None)`): reading it back gives the default value (None for a required
        field), but the file does not have that key."""
        if name not in self._order:
            return
        self._order.remove(name)
        field = type(self).model_fields.get(name)
        if field is None:
            (self.__pydantic_extra__ or {}).pop(name, None)
            return
        self.__pydantic_fields_set__.discard(name)
        vars(self)[name] = None if field.is_required() else field.get_default(call_default_factory=True)

    def value(self, name: str) -> Any:
        """The value of key `name` currently in the file (extra keys outside the schema work too)."""
        if name in type(self).model_fields:
            return self.__dict__[name]
        return (self.__pydantic_extra__ or {})[name]


def result_data(result: RunResult) -> dict[str, Any]:
    """The content of result.json as a dict, in key order and holding the very objects the writer assigned (not copies)."""
    return {name: result.value(name) for name in result._order}


def dump_result(result: RunResult, indent: int | None = None) -> str:
    """The JSON string of `result`: the only place a RunResult becomes text (result.json, last-run.json, `done.result`)."""
    return json.dumps(result_data(result), ensure_ascii=False, indent=indent)

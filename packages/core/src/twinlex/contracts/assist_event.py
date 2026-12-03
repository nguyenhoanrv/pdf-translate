# generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @twinlex/contracts`.

from __future__ import annotations

from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, RootModel, StrictStr


class ReadyEvent(BaseModel):
    """
    Once, when the session can take requests.
    """

    model_config = ConfigDict(
        extra="allow",
    )
    type: Literal["ready"]
    version: StrictStr
    """
    Core version.
    """


class SessionErrorEvent(BaseModel):
    """
    An error of the session or of a line that could not be tied to a question (not JSON, too large, no id).
    """

    model_config = ConfigDict(
        extra="allow",
    )
    type: Literal["error"]
    message: StrictStr


class AgUiEvent(BaseModel):
    """
    An AG-UI event: camelCase keys, `type` in SCREAMING_SNAKE_CASE (`RUN_STARTED`, `TEXT_MESSAGE_CONTENT`, `RUN_ERROR`...). `RUN_ERROR.code` is `cancelled` (the user pressed Stop: what has arrived is kept), `interrupted` (the process stopped or was restarted: nothing is kept), or an error of the question (`bad_request`, `busy`, `timeout`, `llm`, `internal`).
    """

    model_config = ConfigDict(
        extra="allow",
    )
    type: StrictStr


class RunEventLine(BaseModel):
    """
    One AG-UI event of a question. A question is one run: `RUN_STARTED`, `TEXT_MESSAGE_START`, `TEXT_MESSAGE_CONTENT`..., `TEXT_MESSAGE_END`, then exactly one of `RUN_FINISHED` (`result.usage`) or `RUN_ERROR` (`code`). Only those two end a question.
    """

    model_config = ConfigDict(
        extra="allow",
    )
    id: StrictStr
    """
    Request id of the question (also the AG-UI `runId`).
    """
    event: AgUiEvent


class AssistEvent(RootModel[ReadyEvent | SessionErrorEvent | RunEventLine]):
    root: Annotated[
        ReadyEvent | SessionErrorEvent | RunEventLine, Field(title="AssistEvent")
    ]
    """
    One stdout line of `twinlex assist --stdio` (`assist.serve`); logs go to stderr. A line is either outside any question (`ready`, a session `error` with no `id`) or one AG-UI event of the question `id`, wrapped in an envelope because several questions share one stdout and AG-UI text events carry no run id. This schema describes the envelope only; the AG-UI event inside is checked with `ag-ui-protocol` (core) and `@ag-ui/core` (UI). Rust (`assist.rs`) parses each line as a `serde_json::Value`, reads only `id`, `event.type` and `event.code`, and forwards it on `assist://event`; it also writes `RUN_ERROR` lines of its own (process gone, Stop before the question reached the core).
    """

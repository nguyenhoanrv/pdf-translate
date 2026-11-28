# generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.

from __future__ import annotations

from typing import Annotated, Literal
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    RootModel,
    StrictFloat,
    StrictInt,
    StrictStr,
)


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


class DeltaEvent(BaseModel):
    """
    One stdout line of `pdf-translate assist --stdio` (`assist.serve`); logs go to stderr. Rust (`assist.rs`) parses each line as a `serde_json::Value`, uses only `type` and `id`, and forwards it on `assist://event` (it may replace a `cancelled` nobody asked for by an `error`).
    """

    model_config = ConfigDict(
        extra="allow",
    )
    id: StrictStr
    type: Literal["delta"]
    text: StrictStr
    """
    Next piece of the answer.
    """


class ErrorEvent(BaseModel):
    """
    Without `id` for an error of the session or of a line that could not be read (not JSON, too large, no id).
    """

    model_config = ConfigDict(
        extra="allow",
    )
    id: StrictStr | None = None
    """
    May be absent (see above).
    """
    type: Literal["error"]
    message: StrictStr


class CancelledEvent(BaseModel):
    """
    The request stopped after a `cancel` (or because the core was stopped).
    """

    model_config = ConfigDict(
        extra="allow",
    )
    id: StrictStr
    type: Literal["cancelled"]


class AssistUsage(BaseModel):
    model_config = ConfigDict(
        extra="allow",
    )
    prompt_tokens: Annotated[StrictInt, Field(ge=0)]
    completion_tokens: Annotated[StrictInt, Field(ge=0)]
    cost_usd: StrictFloat | None
    """
    Null when the price is unknown.
    """


class DoneEvent(BaseModel):
    """
    One stdout line of `pdf-translate assist --stdio` (`assist.serve`); logs go to stderr. Rust (`assist.rs`) parses each line as a `serde_json::Value`, uses only `type` and `id`, and forwards it on `assist://event` (it may replace a `cancelled` nobody asked for by an `error`).
    """

    model_config = ConfigDict(
        extra="allow",
    )
    id: StrictStr
    type: Literal["done"]
    usage: AssistUsage


class AssistEvent(
    RootModel[ReadyEvent | DeltaEvent | DoneEvent | ErrorEvent | CancelledEvent]
):
    root: Annotated[
        ReadyEvent | DeltaEvent | DoneEvent | ErrorEvent | CancelledEvent,
        Field(discriminator="type", title="AssistEvent"),
    ]
    """
    One stdout line of `pdf-translate assist --stdio` (`assist.serve`); logs go to stderr. Rust (`assist.rs`) parses each line as a `serde_json::Value`, uses only `type` and `id`, and forwards it on `assist://event` (it may replace a `cancelled` nobody asked for by an `error`).
    """

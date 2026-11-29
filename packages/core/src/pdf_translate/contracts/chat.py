# generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.

from __future__ import annotations

from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, RootModel, StrictInt, StrictStr


class ChatRole(RootModel[Literal["user", "assistant"]]):
    root: Literal["user", "assistant"]


class ChatEntry(BaseModel):
    model_config = ConfigDict(
        extra="allow",
    )
    id: StrictStr
    """
    Non-empty (checked by Rust `check_items`).
    """
    role: ChatRole
    content: StrictStr
    paragraph_id: StrictStr | None = None
    """
    May be absent: paragraph used as context of a user message.
    """
    quote: StrictStr | None = None
    """
    May be absent: selection quoted at the top of a user message.
    """
    created_at: StrictStr
    """
    ISO 8601.
    """


class ChatFile(BaseModel):
    """
    `<out>/chat.json`: the "Ask AI" conversation of one translation. Written by the app (Rust `save_chat`, compact JSON plus a newline); read by Rust (strict) and the web UI (`sanitizeChat`, field by field). The core never reads it.
    """

    model_config = ConfigDict(
        extra="allow",
    )
    version: Annotated[StrictInt, Field(ge=0, le=4294967295)]
    """
    Format version, always 1.
    """
    messages: list[ChatEntry]

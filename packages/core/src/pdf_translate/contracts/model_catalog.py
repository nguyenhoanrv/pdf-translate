# generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.

from __future__ import annotations

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictFloat,
    StrictInt,
    StrictStr,
)
from typing import Annotated, Literal


class ProviderInfo(BaseModel):
    model_config = ConfigDict(
        extra="allow",
    )
    id: StrictStr
    """
    Stable id used by `--provider` and the app's settings (`other` is the self-chosen endpoint).
    """
    label: StrictStr
    prefix: StrictStr
    """
    LiteLLM model prefix: models of this provider are written `<prefix>/<name>`.
    """
    key_var: StrictStr
    """
    Environment variable holding the key (`PDF_TRANSLATE_CUSTOM_API_KEY` for `other`, never `OPENAI_API_KEY`).
    """
    requires_key: StrictBool
    needs_base_url: StrictBool
    default_model: StrictStr | None
    """
    Model suggested first; null when the user must type one.
    """
    models_base: StrictStr | None
    """
    Base URL used to list models live over the OpenAI-compatible route; null when LiteLLM has its own listing for the provider or the URL is the user's.
    """
    live_only: StrictBool
    """
    True when the price table lacks most of this provider's models: the app should offer the live list.
    """


class ModelInfo(BaseModel):
    model_config = ConfigDict(
        extra="allow",
    )
    id: StrictStr
    """
    Model in LiteLLM syntax, `<prefix>/<name>`.
    """
    price_in: Annotated[StrictFloat | None, Field(ge=0.0)]
    """
    USD per million input tokens; null when the price table does not know the model.
    """
    price_out: Annotated[StrictFloat | None, Field(ge=0.0)]
    """
    USD per million output tokens; null when unknown.
    """
    max_input_tokens: Annotated[StrictInt | None, Field(ge=0)]
    chat: StrictBool | None
    """
    True when the model can translate text, false when its name or price-table mode says it cannot (speech, image, embedding, guard...), null when unknown (live lists keep such models, the UI labels them).
    """


class ModelCatalog(BaseModel):
    """
    The one stdout line of `pdf-translate catalog`: the provider table, plus the models of one provider when `--provider` is given (from LiteLLM's price table, or from the provider itself with `--live`). Rust forwards it unchanged to the web UI.
    """

    model_config = ConfigDict(
        extra="allow",
    )
    providers: list[ProviderInfo]
    """
    Every provider the app offers, in display order.
    """
    provider: StrictStr | None
    """
    The provider the models belong to; null when no `--provider` was given.
    """
    models: list[ModelInfo] | None
    """
    Models of `provider`; null when no `--provider` was given.
    """
    source: Literal["registry", "live"] | None
    """
    `registry`: LiteLLM's bundled price table (a suggestion list, fixed by the installed version); `live`: what the provider reports now. Null when no `--provider` was given.
    """

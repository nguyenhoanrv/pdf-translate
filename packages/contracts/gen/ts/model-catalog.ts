// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
// Types of model-catalog.schema.json, and `ModelCatalogSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * The one stdout line of `pdf-translate catalog`: the provider table, plus the models of one provider when `--provider` is given (from LiteLLM's price table, or from the provider itself with `--live`). Rust forwards it unchanged to the web UI.
 */
export interface ModelCatalog {
  /**
   * Every provider the app offers, in display order.
   */
  providers: ProviderInfo[];
  /**
   * The provider the models belong to; null when no `--provider` was given.
   */
  provider: string | null;
  /**
   * Models of `provider`; null when no `--provider` was given.
   */
  models: ModelInfo[] | null;
  /**
   * `registry`: LiteLLM's bundled price table (a suggestion list, fixed by the installed version); `live`: what the provider reports now. Null when no `--provider` was given.
   */
  source: "registry" | "live" | null;
}
/**
 * This interface was referenced by `ModelCatalog`'s JSON-Schema
 * via the `definition` "ProviderInfo".
 */
export interface ProviderInfo {
  /**
   * Stable id used by `--provider` and the app's settings (`other` is the self-chosen endpoint).
   */
  id: string;
  label: string;
  /**
   * LiteLLM model prefix: models of this provider are written `<prefix>/<name>`.
   */
  prefix: string;
  /**
   * Environment variable holding the key (`PDF_TRANSLATE_CUSTOM_API_KEY` for `other`, never `OPENAI_API_KEY`).
   */
  key_var: string;
  requires_key: boolean;
  needs_base_url: boolean;
  /**
   * Model suggested first; null when the user must type one.
   */
  default_model: string | null;
  /**
   * Base URL used to list models live over the OpenAI-compatible route; null when LiteLLM has its own listing for the provider or the URL is the user's.
   */
  models_base: string | null;
  /**
   * True when the price table lacks most of this provider's models: the app should offer the live list.
   */
  live_only: boolean;
}
/**
 * This interface was referenced by `ModelCatalog`'s JSON-Schema
 * via the `definition` "ModelInfo".
 */
export interface ModelInfo {
  /**
   * Model in LiteLLM syntax, `<prefix>/<name>`.
   */
  id: string;
  /**
   * USD per million input tokens; null when the price table does not know the model.
   */
  price_in: number | null;
  /**
   * USD per million output tokens; null when unknown.
   */
  price_out: number | null;
  max_input_tokens: number | null;
  /**
   * True when the model can translate text, false when its name or price-table mode says it cannot (speech, image, embedding, guard...), null when unknown (live lists keep such models, the UI labels them).
   */
  chat: boolean | null;
}

/** model-catalog.schema.json, with references to other schema files inlined. */
export const ModelCatalogJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://pdf-translate.invalid/contracts/model-catalog.schema.json",
  "title": "ModelCatalog",
  "description": "The one stdout line of `pdf-translate catalog`: the provider table, plus the models of one provider when `--provider` is given (from LiteLLM's price table, or from the provider itself with `--live`). Rust forwards it unchanged to the web UI.",
  "type": "object",
  "required": [
    "providers",
    "provider",
    "models",
    "source"
  ],
  "additionalProperties": false,
  "properties": {
    "providers": {
      "description": "Every provider the app offers, in display order.",
      "type": "array",
      "items": {
        "$ref": "#/definitions/ProviderInfo"
      }
    },
    "provider": {
      "description": "The provider the models belong to; null when no `--provider` was given.",
      "type": [
        "string",
        "null"
      ]
    },
    "models": {
      "description": "Models of `provider`; null when no `--provider` was given.",
      "type": [
        "array",
        "null"
      ],
      "items": {
        "$ref": "#/definitions/ModelInfo"
      }
    },
    "source": {
      "description": "`registry`: LiteLLM's bundled price table (a suggestion list, fixed by the installed version); `live`: what the provider reports now. Null when no `--provider` was given.",
      "type": [
        "string",
        "null"
      ],
      "enum": [
        "registry",
        "live",
        null
      ]
    }
  },
  "definitions": {
    "ProviderInfo": {
      "type": "object",
      "required": [
        "id",
        "label",
        "prefix",
        "key_var",
        "requires_key",
        "needs_base_url",
        "default_model",
        "models_base",
        "live_only"
      ],
      "additionalProperties": false,
      "properties": {
        "id": {
          "description": "Stable id used by `--provider` and the app's settings (`other` is the self-chosen endpoint).",
          "type": "string"
        },
        "label": {
          "type": "string"
        },
        "prefix": {
          "description": "LiteLLM model prefix: models of this provider are written `<prefix>/<name>`.",
          "type": "string"
        },
        "key_var": {
          "description": "Environment variable holding the key (`PDF_TRANSLATE_CUSTOM_API_KEY` for `other`, never `OPENAI_API_KEY`).",
          "type": "string"
        },
        "requires_key": {
          "type": "boolean"
        },
        "needs_base_url": {
          "type": "boolean"
        },
        "default_model": {
          "description": "Model suggested first; null when the user must type one.",
          "type": [
            "string",
            "null"
          ]
        },
        "models_base": {
          "description": "Base URL used to list models live over the OpenAI-compatible route; null when LiteLLM has its own listing for the provider or the URL is the user's.",
          "type": [
            "string",
            "null"
          ]
        },
        "live_only": {
          "description": "True when the price table lacks most of this provider's models: the app should offer the live list.",
          "type": "boolean"
        }
      }
    },
    "ModelInfo": {
      "type": "object",
      "required": [
        "id",
        "price_in",
        "price_out",
        "max_input_tokens",
        "chat"
      ],
      "additionalProperties": false,
      "properties": {
        "id": {
          "description": "Model in LiteLLM syntax, `<prefix>/<name>`.",
          "type": "string"
        },
        "price_in": {
          "description": "USD per million input tokens; null when the price table does not know the model.",
          "type": [
            "number",
            "null"
          ],
          "minimum": 0
        },
        "price_out": {
          "description": "USD per million output tokens; null when unknown.",
          "type": [
            "number",
            "null"
          ],
          "minimum": 0
        },
        "max_input_tokens": {
          "type": [
            "integer",
            "null"
          ],
          "minimum": 0
        },
        "chat": {
          "description": "True when the model can translate text, false when its name or price-table mode says it cannot (speech, image, embedding, guard...), null when unknown (live lists keep such models, the UI labels them).",
          "type": [
            "boolean",
            "null"
          ]
        }
      }
    }
  }
};

export const ModelCatalogSchema = z.fromJSONSchema(ModelCatalogJsonSchema) as z.ZodType<ModelCatalog>;

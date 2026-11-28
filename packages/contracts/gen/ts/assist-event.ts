// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
// Types of assist-event.schema.json, and `AssistEventSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * One stdout line of `pdf-translate assist --stdio` (`assist.serve`); logs go to stderr. Rust (`assist.rs`) parses each line as a `serde_json::Value`, uses only `type` and `id`, and forwards it on `assist://event` (it may replace a `cancelled` nobody asked for by an `error`).
 */
export type AssistEvent = ReadyEvent | DeltaEvent | DoneEvent | ErrorEvent | CancelledEvent;

/**
 * Once, when the session can take requests.
 */
export interface ReadyEvent {
  type: "ready";
  /**
   * Core version.
   */
  version: string;
}
export interface DeltaEvent {
  id: string;
  type: "delta";
  /**
   * Next piece of the answer.
   */
  text: string;
}
export interface DoneEvent {
  id: string;
  type: "done";
  usage: AssistUsage;
}
export interface AssistUsage {
  prompt_tokens: number;
  completion_tokens: number;
  /**
   * Null when the price is unknown.
   */
  cost_usd: number | null;
}
/**
 * Without `id` for an error of the session or of a line that could not be read (not JSON, too large, no id).
 */
export interface ErrorEvent {
  /**
   * May be absent (see above).
   */
  id?: string;
  type: "error";
  message: string;
}
/**
 * The request stopped after a `cancel` (or because the core was stopped).
 */
export interface CancelledEvent {
  id: string;
  type: "cancelled";
}

/** assist-event.schema.json, with references to other schema files inlined. */
export const AssistEventJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://pdf-translate.invalid/contracts/assist-event.schema.json",
  "title": "AssistEvent",
  "description": "One stdout line of `pdf-translate assist --stdio` (`assist.serve`); logs go to stderr. Rust (`assist.rs`) parses each line as a `serde_json::Value`, uses only `type` and `id`, and forwards it on `assist://event` (it may replace a `cancelled` nobody asked for by an `error`).",
  "type": "object",
  "discriminator": {
    "propertyName": "type"
  },
  "oneOf": [
    {
      "title": "ReadyEvent",
      "description": "Once, when the session can take requests.",
      "type": "object",
      "required": [
        "type",
        "version"
      ],
      "properties": {
        "type": {
          "type": "string",
          "const": "ready"
        },
        "version": {
          "description": "Core version.",
          "type": "string"
        }
      }
    },
    {
      "title": "DeltaEvent",
      "type": "object",
      "required": [
        "id",
        "type",
        "text"
      ],
      "properties": {
        "id": {
          "type": "string"
        },
        "type": {
          "type": "string",
          "const": "delta"
        },
        "text": {
          "description": "Next piece of the answer.",
          "type": "string"
        }
      }
    },
    {
      "title": "DoneEvent",
      "type": "object",
      "required": [
        "id",
        "type",
        "usage"
      ],
      "properties": {
        "id": {
          "type": "string"
        },
        "type": {
          "type": "string",
          "const": "done"
        },
        "usage": {
          "$ref": "#/definitions/AssistUsage"
        }
      }
    },
    {
      "title": "ErrorEvent",
      "description": "Without `id` for an error of the session or of a line that could not be read (not JSON, too large, no id).",
      "type": "object",
      "required": [
        "type",
        "message"
      ],
      "properties": {
        "id": {
          "description": "May be absent (see above).",
          "type": "string"
        },
        "type": {
          "type": "string",
          "const": "error"
        },
        "message": {
          "type": "string"
        }
      }
    },
    {
      "title": "CancelledEvent",
      "description": "The request stopped after a `cancel` (or because the core was stopped).",
      "type": "object",
      "required": [
        "id",
        "type"
      ],
      "properties": {
        "id": {
          "type": "string"
        },
        "type": {
          "type": "string",
          "const": "cancelled"
        }
      }
    }
  ],
  "definitions": {
    "AssistUsage": {
      "type": "object",
      "required": [
        "prompt_tokens",
        "completion_tokens",
        "cost_usd"
      ],
      "properties": {
        "prompt_tokens": {
          "type": "integer",
          "minimum": 0
        },
        "completion_tokens": {
          "type": "integer",
          "minimum": 0
        },
        "cost_usd": {
          "description": "Null when the price is unknown.",
          "type": [
            "number",
            "null"
          ]
        }
      }
    }
  }
};

export const AssistEventSchema = z.fromJSONSchema(AssistEventJsonSchema) as z.ZodType<AssistEvent>;

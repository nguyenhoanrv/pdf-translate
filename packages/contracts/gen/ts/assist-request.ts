// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @twinlex/contracts`.
// Types of assist-request.schema.json, and `AssistRequestSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * One stdin line of `twinlex assist --stdio`. Written only by Rust (`assist.rs` `prepare_ask`, `cancel_line`) after its own checks, never by the web UI; read by the core (`assist.Assistant.handle_line`, key by key: unknown keys are ignored, a bad request gets an `error` event and the session goes on). Lines are under 4 MB.
 */
export type AssistRequest = AskRequest | CancelRequest;

export interface AskRequest {
  /**
   * 1 to 100 characters, unique among the pending requests.
   */
  id: string;
  type: "ask";
  mode: "explain" | "chat";
  /**
   * May be absent: then `TWINLEX_MODEL` of the env file, then the default model.
   */
  model?: string;
  /**
   * Canonical path of a known translation directory.
   */
  out_dir: string;
  /**
   * Always written by Rust (empty when none); explain needs it non-empty.
   */
  selection: string;
  /**
   * May be absent.
   */
  paragraph_id?: string;
  /**
   * May be absent.
   */
  side?: "src" | "dst";
  /**
   * Always written by Rust (empty for explain). Chat: history, the last one from the user.
   */
  messages: ChatMessage[];
  /**
   * May be absent (`passage`). `passage`: the open passage, its summary and the glossary; `book` (chat only): the core searches the whole book and sends only the excerpts it found.
   */
  scope?: "passage" | "book";
  /**
   * Present with `scope` `book` only: absolute path of the original PDF of the book being read. Rust fills it from the PDF it opened next to `out_dir` (never from the web UI) and checks that `out_dir` is that PDF's `<name>-vi/` folder; the core reads it only to build the book index.
   */
  pdf?: string;
}
export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}
export interface CancelRequest {
  id: string;
  type: "cancel";
}

/** assist-request.schema.json, with references to other schema files inlined. */
export const AssistRequestJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://twinlex.invalid/contracts/assist-request.schema.json",
  "title": "AssistRequest",
  "description": "One stdin line of `twinlex assist --stdio`. Written only by Rust (`assist.rs` `prepare_ask`, `cancel_line`) after its own checks, never by the web UI; read by the core (`assist.Assistant.handle_line`, key by key: unknown keys are ignored, a bad request gets an `error` event and the session goes on). Lines are under 4 MB.",
  "type": "object",
  "discriminator": {
    "propertyName": "type"
  },
  "oneOf": [
    {
      "title": "AskRequest",
      "type": "object",
      "required": [
        "id",
        "type",
        "mode",
        "out_dir",
        "selection",
        "messages"
      ],
      "properties": {
        "id": {
          "description": "1 to 100 characters, unique among the pending requests.",
          "type": "string",
          "minLength": 1,
          "maxLength": 100
        },
        "type": {
          "type": "string",
          "const": "ask"
        },
        "mode": {
          "type": "string",
          "enum": [
            "explain",
            "chat"
          ]
        },
        "model": {
          "description": "May be absent: then `TWINLEX_MODEL` of the env file, then the default model.",
          "type": "string"
        },
        "out_dir": {
          "description": "Canonical path of a known translation directory.",
          "type": "string"
        },
        "selection": {
          "description": "Always written by Rust (empty when none); explain needs it non-empty.",
          "type": "string"
        },
        "paragraph_id": {
          "description": "May be absent.",
          "type": "string"
        },
        "side": {
          "description": "May be absent.",
          "type": "string",
          "enum": [
            "src",
            "dst"
          ]
        },
        "messages": {
          "description": "Always written by Rust (empty for explain). Chat: history, the last one from the user.",
          "type": "array",
          "items": {
            "$ref": "#/definitions/ChatMessage"
          }
        },
        "scope": {
          "description": "May be absent (`passage`). `passage`: the open passage, its summary and the glossary; `book` (chat only): the core searches the whole book and sends only the excerpts it found.",
          "type": "string",
          "enum": [
            "passage",
            "book"
          ]
        },
        "pdf": {
          "description": "Present with `scope` `book` only: absolute path of the original PDF of the book being read. Rust fills it from the PDF it opened next to `out_dir` (never from the web UI) and checks that `out_dir` is that PDF's `<name>-vi/` folder; the core reads it only to build the book index.",
          "type": "string"
        }
      }
    },
    {
      "title": "CancelRequest",
      "type": "object",
      "required": [
        "id",
        "type"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 100
        },
        "type": {
          "type": "string",
          "const": "cancel"
        }
      }
    }
  ],
  "definitions": {
    "ChatMessage": {
      "type": "object",
      "required": [
        "role",
        "content"
      ],
      "properties": {
        "role": {
          "type": "string",
          "enum": [
            "user",
            "assistant"
          ]
        },
        "content": {
          "type": "string"
        }
      }
    }
  }
};

export const AssistRequestSchema = z.fromJSONSchema(AssistRequestJsonSchema) as z.ZodType<AssistRequest>;

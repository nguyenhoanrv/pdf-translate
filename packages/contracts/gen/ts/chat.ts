// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @twinlex/contracts`.
// Types of chat.schema.json, and `ChatFileSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * This interface was referenced by `ChatFile`'s JSON-Schema
 * via the `definition` "ChatRole".
 */
export type ChatRole = "user" | "assistant";
/**
 * `passage`: the open passage, its summary and the glossary; `book`: excerpts found in the whole book.
 *
 * This interface was referenced by `ChatFile`'s JSON-Schema
 * via the `definition` "ChatScope".
 */
export type ChatScope = "passage" | "book";

/**
 * `<out>/chat.json`: the "Ask AI" conversation of one translation. Written by the app (Rust `save_chat`, compact JSON plus a newline); read by Rust (strict) and the web UI (`sanitizeChat`, field by field). The core never reads it.
 */
export interface ChatFile {
  /**
   * Format version, always 2 (assistant answers may carry `scope` and `citations`). Version 1 had neither field; Rust upgrades it on read (the file is only rewritten when the conversation changes), the web UI does not check the version.
   */
  version: number;
  messages: ChatEntry[];
}
/**
 * This interface was referenced by `ChatFile`'s JSON-Schema
 * via the `definition` "ChatEntry".
 */
export interface ChatEntry {
  /**
   * Non-empty (checked by Rust `check_items`).
   */
  id: string;
  role: ChatRole;
  content: string;
  /**
   * May be absent: paragraph used as context of a user message.
   */
  paragraph_id?: string;
  /**
   * May be absent: selection quoted at the top of a user message.
   */
  quote?: string;
  /**
   * May be absent (an answer about the open passage): what an assistant answer was grounded on.
   */
  scope?: "passage" | "book";
  /**
   * May be absent (no citation): the `[n]` markers of an assistant answer and the place each one points to. Book excerpts are never stored.
   */
  citations?: ChatCitation[];
  /**
   * ISO 8601.
   */
  created_at: string;
}
/**
 * This interface was referenced by `ChatFile`'s JSON-Schema
 * via the `definition` "ChatCitation".
 */
export interface ChatCitation {
  /**
   * Number of the `[n]` marker in the answer, from 1. 0 is rejected by Rust `check_items` and the web UI, not by the shape.
   */
  n: number;
  /**
   * 1-based page number of the cited excerpt. Page 0 is rejected by Rust `check_items` and the web UI, not by the shape.
   */
  page: number;
  /**
   * May be absent (page not translated, or no paragraph matched): paragraph of the translation the excerpt belongs to.
   */
  paragraph_id?: string;
  /**
   * Whether the page was translated when the answer was given.
   */
  translated: boolean;
  /**
   * May be absent: box of the cited excerpt on the original page, `[x0, y0, x1, y1]` normalized 0..1 in the frame of `paragraphs.json` `src_box` (unrotated CropBox, top-left origin). Once the page gets translated, the app joins it to the paragraph it overlaps most.
   *
   * @minItems 4
   * @maxItems 4
   */
  box?: [number, number, number, number];
}

/** chat.schema.json, with references to other schema files inlined. */
export const ChatFileJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://twinlex.invalid/contracts/chat.schema.json",
  "title": "ChatFile",
  "description": "`<out>/chat.json`: the \"Ask AI\" conversation of one translation. Written by the app (Rust `save_chat`, compact JSON plus a newline); read by Rust (strict) and the web UI (`sanitizeChat`, field by field). The core never reads it.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "version",
    "messages"
  ],
  "properties": {
    "version": {
      "description": "Format version, always 2 (assistant answers may carry `scope` and `citations`). Version 1 had neither field; Rust upgrades it on read (the file is only rewritten when the conversation changes), the web UI does not check the version.",
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "messages": {
      "type": "array",
      "items": {
        "$ref": "#/definitions/ChatEntry"
      }
    }
  },
  "definitions": {
    "ChatEntry": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "role",
        "content",
        "created_at"
      ],
      "properties": {
        "id": {
          "description": "Non-empty (checked by Rust `check_items`).",
          "type": "string"
        },
        "role": {
          "$ref": "#/definitions/ChatRole"
        },
        "content": {
          "type": "string"
        },
        "paragraph_id": {
          "description": "May be absent: paragraph used as context of a user message.",
          "type": "string"
        },
        "quote": {
          "description": "May be absent: selection quoted at the top of a user message.",
          "type": "string"
        },
        "scope": {
          "description": "May be absent (an answer about the open passage): what an assistant answer was grounded on.",
          "$ref": "#/definitions/ChatScope"
        },
        "citations": {
          "description": "May be absent (no citation): the `[n]` markers of an assistant answer and the place each one points to. Book excerpts are never stored.",
          "type": "array",
          "items": {
            "$ref": "#/definitions/ChatCitation"
          }
        },
        "created_at": {
          "description": "ISO 8601.",
          "type": "string"
        }
      }
    },
    "ChatRole": {
      "type": "string",
      "enum": [
        "user",
        "assistant"
      ]
    },
    "ChatScope": {
      "description": "`passage`: the open passage, its summary and the glossary; `book`: excerpts found in the whole book.",
      "type": "string",
      "enum": [
        "passage",
        "book"
      ]
    },
    "ChatCitation": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "n",
        "page",
        "translated"
      ],
      "properties": {
        "n": {
          "description": "Number of the `[n]` marker in the answer, from 1. 0 is rejected by Rust `check_items` and the web UI, not by the shape.",
          "type": "integer",
          "minimum": 0,
          "maximum": 4294967295
        },
        "page": {
          "description": "1-based page number of the cited excerpt. Page 0 is rejected by Rust `check_items` and the web UI, not by the shape.",
          "type": "integer",
          "minimum": 0,
          "maximum": 4294967295
        },
        "paragraph_id": {
          "description": "May be absent (page not translated, or no paragraph matched): paragraph of the translation the excerpt belongs to.",
          "type": "string"
        },
        "translated": {
          "description": "Whether the page was translated when the answer was given.",
          "type": "boolean"
        },
        "box": {
          "description": "May be absent: box of the cited excerpt on the original page, `[x0, y0, x1, y1]` normalized 0..1 in the frame of `paragraphs.json` `src_box` (unrotated CropBox, top-left origin). Once the page gets translated, the app joins it to the paragraph it overlaps most.",
          "type": "array",
          "items": {
            "type": "number"
          },
          "minItems": 4,
          "maxItems": 4
        }
      }
    }
  }
};

export const ChatFileSchema = z.fromJSONSchema(ChatFileJsonSchema) as z.ZodType<ChatFile>;

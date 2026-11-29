// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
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
 * `<out>/chat.json`: the "Ask AI" conversation of one translation. Written by the app (Rust `save_chat`, compact JSON plus a newline); read by Rust (strict) and the web UI (`sanitizeChat`, field by field). The core never reads it.
 */
export interface ChatFile {
  /**
   * Format version, always 1.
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
   * ISO 8601.
   */
  created_at: string;
}

/** chat.schema.json, with references to other schema files inlined. */
export const ChatFileJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://pdf-translate.invalid/contracts/chat.schema.json",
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
      "description": "Format version, always 1.",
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
    }
  }
};

export const ChatFileSchema = z.fromJSONSchema(ChatFileJsonSchema) as z.ZodType<ChatFile>;

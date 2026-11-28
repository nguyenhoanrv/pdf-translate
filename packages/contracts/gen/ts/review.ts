// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
// Types of review.schema.json, and `ReviewLineSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * One line of `<out>/review.jsonl`, the review-pass log (`review.ProxyState.log`): only appended to (append and rebuild add to the old log; a new plain translation keeps only the lines of its `run_ids`). Two kinds of line: an edit kept or rejected (`changed`, `rejected`) and the per-batch outcome (`items`). Rust (`parse_review`) reads only the first kind, line by line, and skips every other line (broken, `items`, or without `run_id`).
 */
export type ReviewLine = ReviewEntry | ReviewItems;

/**
 * An edit of the review pass that was kept (`changed`, also the verbatim reference entries and the Japanese output repairs) or rejected by the guard (`rejected`). Keys in the order the core writes them; `run_id` comes last.
 */
export interface ReviewEntry {
  /**
   * Always written: Unix time (seconds, fractional).
   */
  ts?: number;
  status: "changed" | "rejected";
  /**
   * May be absent: why the guard rejected it, or what was changed without the reviewer (reference kept verbatim, Japanese repairs).
   */
  reason?: string;
  /**
   * Joins the paragraph in `paragraphs.json`.
   */
  source_key: string;
  /**
   * Always written: the draft translation.
   */
  draft?: string;
  /**
   * `changed` only: the translation that was used.
   */
  final?: string;
  /**
   * `rejected` only: the reviewer's text that was rejected.
   */
  edited?: string;
  /**
   * May be absent: length of the source text.
   */
  src_chars?: number;
  /**
   * Always written since 2026-11-24; older lines have none and are ignored by Rust.
   */
  run_id: string;
}
/**
 * The outcome of every paragraph of one reviewed batch, including unchanged ones.
 */
export interface ReviewItems {
  /**
   * Always written.
   */
  ts?: number;
  status: "items";
  items: ReviewItemOutcome[];
  /**
   * Always written since 2026-11-24.
   */
  run_id?: string;
}
export interface ReviewItemOutcome {
  src_chars: number;
  has_digit: boolean;
  changed: boolean;
}

/** review.schema.json, with references to other schema files inlined. */
export const ReviewLineJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://pdf-translate.invalid/contracts/review.schema.json",
  "title": "ReviewLine",
  "description": "One line of `<out>/review.jsonl`, the review-pass log (`review.ProxyState.log`): only appended to (append and rebuild add to the old log; a new plain translation keeps only the lines of its `run_ids`). Two kinds of line: an edit kept or rejected (`changed`, `rejected`) and the per-batch outcome (`items`). Rust (`parse_review`) reads only the first kind, line by line, and skips every other line (broken, `items`, or without `run_id`).",
  "anyOf": [
    {
      "$ref": "#/definitions/ReviewEntry"
    },
    {
      "$ref": "#/definitions/ReviewItems"
    }
  ],
  "definitions": {
    "ReviewEntry": {
      "description": "An edit of the review pass that was kept (`changed`, also the verbatim reference entries and the Japanese output repairs) or rejected by the guard (`rejected`). Keys in the order the core writes them; `run_id` comes last.",
      "type": "object",
      "required": [
        "status",
        "source_key",
        "run_id"
      ],
      "properties": {
        "ts": {
          "description": "Always written: Unix time (seconds, fractional).",
          "type": "number"
        },
        "status": {
          "type": "string",
          "enum": [
            "changed",
            "rejected"
          ]
        },
        "reason": {
          "description": "May be absent: why the guard rejected it, or what was changed without the reviewer (reference kept verbatim, Japanese repairs).",
          "type": "string"
        },
        "source_key": {
          "description": "Joins the paragraph in `paragraphs.json`.",
          "type": "string"
        },
        "draft": {
          "description": "Always written: the draft translation.",
          "type": "string"
        },
        "final": {
          "description": "`changed` only: the translation that was used.",
          "type": "string"
        },
        "edited": {
          "description": "`rejected` only: the reviewer's text that was rejected.",
          "type": "string"
        },
        "src_chars": {
          "description": "May be absent: length of the source text.",
          "type": "integer",
          "minimum": 0
        },
        "run_id": {
          "description": "Always written since 2026-11-24; older lines have none and are ignored by Rust.",
          "type": "string"
        }
      }
    },
    "ReviewItems": {
      "description": "The outcome of every paragraph of one reviewed batch, including unchanged ones.",
      "type": "object",
      "required": [
        "status",
        "items"
      ],
      "properties": {
        "ts": {
          "description": "Always written.",
          "type": "number"
        },
        "status": {
          "type": "string",
          "const": "items"
        },
        "items": {
          "type": "array",
          "items": {
            "$ref": "#/definitions/ReviewItemOutcome"
          }
        },
        "run_id": {
          "description": "Always written since 2026-11-24.",
          "type": "string"
        }
      }
    },
    "ReviewItemOutcome": {
      "type": "object",
      "required": [
        "src_chars",
        "has_digit",
        "changed"
      ],
      "properties": {
        "src_chars": {
          "type": "integer",
          "minimum": 0
        },
        "has_digit": {
          "type": "boolean"
        },
        "changed": {
          "type": "boolean"
        }
      }
    }
  }
};

export const ReviewLineSchema = z.fromJSONSchema(ReviewLineJsonSchema) as z.ZodType<ReviewLine>;

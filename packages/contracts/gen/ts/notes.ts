// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
// Types of notes.schema.json, and `NotesFileSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * Which PDF: `src` the original, `dst` the translation.
 *
 * This interface was referenced by `NotesFile`'s JSON-Schema
 * via the `definition` "Side".
 */
export type Side = "src" | "dst";
/**
 * yellow: key point, blue: to review, red: mistranslated, green: to remember.
 *
 * This interface was referenced by `NotesFile`'s JSON-Schema
 * via the `definition` "HighlightColor".
 */
export type HighlightColor = "yellow" | "blue" | "red" | "green";
/**
 * Normalized rectangle [x0, y0, x1, y1] in 0..1, origin top left.
 *
 * @minItems 4
 * @maxItems 4
 *
 * This interface was referenced by `NotesFile`'s JSON-Schema
 * via the `definition` "Box4".
 */
export type Box4 = [number, number, number, number];

/**
 * `<out>/notes.json`: highlights and notes of one translation. Written by the app (Rust `save_notes`, compact JSON plus a newline); read by Rust (strict: unknown keys and other versions are rejected), the web UI (`sanitizeNotes`, field by field) and the core (`annotate.py`, item by item).
 */
export interface NotesFile {
  /**
   * Format version, always 2 (highlights with a color). Version 1 had no `color`; Rust and the core reject it, the web UI drops its items.
   */
  version: number;
  highlights: Highlight[];
}
/**
 * This interface was referenced by `NotesFile`'s JSON-Schema
 * via the `definition` "Highlight".
 */
export interface Highlight {
  /**
   * Non-empty (checked by Rust `check_items`, not by the shape).
   */
  id: string;
  /**
   * Paragraph of `paragraphs.json`; empty when the highlight was made without a paragraph map or outside every paragraph.
   */
  paragraph_id: string;
  side: Side;
  /**
   * 1-based page number. Page 0 is rejected by Rust `check_items`, the web UI and the core, not by the shape.
   */
  page: number;
  color: HighlightColor;
  /**
   * Rectangles in the page's rotated view; the web UI keeps at most 500.
   */
  rects: Box4[];
  /**
   * Selected text (the web UI keeps at most 4000 characters).
   */
  text: string;
  /**
   * Position of `text` in the paragraph's text; -1 when unknown.
   */
  offset: number;
  /**
   * May be absent (no note). Never empty when written by the web UI.
   */
  note?: string;
  /**
   * ISO 8601.
   */
  created_at: string;
  /**
   * May be absent; written only as `true` (text no longer found after a rebuild, the highlight now covers the whole paragraph).
   */
  needs_review?: boolean;
}

/** notes.schema.json, with references to other schema files inlined. */
export const NotesFileJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://pdf-translate.invalid/contracts/notes.schema.json",
  "title": "NotesFile",
  "description": "`<out>/notes.json`: highlights and notes of one translation. Written by the app (Rust `save_notes`, compact JSON plus a newline); read by Rust (strict: unknown keys and other versions are rejected), the web UI (`sanitizeNotes`, field by field) and the core (`annotate.py`, item by item).",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "version",
    "highlights"
  ],
  "properties": {
    "version": {
      "description": "Format version, always 2 (highlights with a color). Version 1 had no `color`; Rust and the core reject it, the web UI drops its items.",
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "highlights": {
      "type": "array",
      "items": {
        "$ref": "#/definitions/Highlight"
      }
    }
  },
  "definitions": {
    "Highlight": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "paragraph_id",
        "side",
        "page",
        "color",
        "rects",
        "text",
        "offset",
        "created_at"
      ],
      "properties": {
        "id": {
          "description": "Non-empty (checked by Rust `check_items`, not by the shape).",
          "type": "string"
        },
        "paragraph_id": {
          "description": "Paragraph of `paragraphs.json`; empty when the highlight was made without a paragraph map or outside every paragraph.",
          "type": "string"
        },
        "side": {
          "$ref": "#/definitions/Side"
        },
        "page": {
          "description": "1-based page number. Page 0 is rejected by Rust `check_items`, the web UI and the core, not by the shape.",
          "type": "integer",
          "minimum": 0,
          "maximum": 4294967295
        },
        "color": {
          "$ref": "#/definitions/HighlightColor"
        },
        "rects": {
          "description": "Rectangles in the page's rotated view; the web UI keeps at most 500.",
          "type": "array",
          "items": {
            "$ref": "#/definitions/Box4"
          }
        },
        "text": {
          "description": "Selected text (the web UI keeps at most 4000 characters).",
          "type": "string"
        },
        "offset": {
          "description": "Position of `text` in the paragraph's text; -1 when unknown.",
          "type": "integer",
          "minimum": -1
        },
        "note": {
          "description": "May be absent (no note). Never empty when written by the web UI.",
          "type": "string"
        },
        "created_at": {
          "description": "ISO 8601.",
          "type": "string"
        },
        "needs_review": {
          "description": "May be absent; written only as `true` (text no longer found after a rebuild, the highlight now covers the whole paragraph).",
          "type": "boolean"
        }
      }
    },
    "Side": {
      "description": "Which PDF: `src` the original, `dst` the translation.",
      "type": "string",
      "enum": [
        "src",
        "dst"
      ]
    },
    "HighlightColor": {
      "description": "yellow: key point, blue: to review, red: mistranslated, green: to remember.",
      "type": "string",
      "enum": [
        "yellow",
        "blue",
        "red",
        "green"
      ]
    },
    "Box4": {
      "description": "Normalized rectangle [x0, y0, x1, y1] in 0..1, origin top left.",
      "type": "array",
      "items": {
        "type": "number"
      },
      "minItems": 4,
      "maxItems": 4
    }
  }
};

export const NotesFileSchema = z.fromJSONSchema(NotesFileJsonSchema) as z.ZodType<NotesFile>;

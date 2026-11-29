// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
// Types of paragraphs.schema.json, and `ParagraphMapFileSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * Normalized rectangle [x0, y0, x1, y1] in 0..1 of the unrotated CropBox, origin top left, 5 decimals.
 *
 * @minItems 4
 * @maxItems 4
 *
 * This interface was referenced by `ParagraphMapFile`'s JSON-Schema
 * via the `definition` "Box4".
 */
export type Box4 = [number, number, number, number];

/**
 * `<out>/paragraphs.json`, the paragraph map (`parmap.write_map`): for each paragraph, its boxes on the original and on the translation and both texts. Written by the core (indent 1); read by Rust (`load_paragraph_map`: only checks `version` 1 and a `paragraphs` array, then passes the JSON through), the web UI (`parseParagraphMap`, record by record) and the core. Up to 64 MB.
 */
export interface ParagraphMapFile {
  /**
   * Always 1.
   */
  version: number;
  /**
   * File name of the original PDF.
   */
  source_pdf: string;
  /**
   * ISO 8601 with offset.
   */
  run_started_at: string;
  /**
   * `pdf-translate <version>`.
   */
  generator: string;
  /**
   * Sorted by page, then by the index in the id.
   */
  paragraphs: ParagraphRecord[];
  /**
   * May be absent (then 0): commit count of a book translated in parts, equal to `result.json` `book_rev` when both files belong to the same commit.
   */
  book_rev?: number;
}
/**
 * This interface was referenced by `ParagraphMapFile`'s JSON-Schema
 * via the `definition` "ParagraphRecord".
 */
export interface ParagraphRecord {
  /**
   * `p<page>-<index, 2 digits>-<6 hex of the source text hash>`.
   */
  id: string;
  /**
   * 1-based.
   */
  page: number;
  kind: "body" | "toc" | "image";
  /**
   * Always written since 2026-11-24 (missing before): BabelDOC layout label (`title`, `text`, `caption`...); null for `toc` and `image`, and when BabelDOC gave none.
   */
  layout_label?: string | null;
  src_box: Box4;
  dst_boxes: Box4[];
  src_text: string;
  /**
   * Readable translation (style tags removed, placeholders replaced).
   */
  dst_text: string;
  source_key: string;
  /**
   * Source text exactly as the proxy received it (with placeholders).
   */
  src_raw: string;
  /**
   * Raw translation with placeholders: what the app's editor shows.
   */
  dst_raw: string;
}

/** paragraphs.schema.json, with references to other schema files inlined. */
export const ParagraphMapFileJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://pdf-translate.invalid/contracts/paragraphs.schema.json",
  "title": "ParagraphMapFile",
  "description": "`<out>/paragraphs.json`, the paragraph map (`parmap.write_map`): for each paragraph, its boxes on the original and on the translation and both texts. Written by the core (indent 1); read by Rust (`load_paragraph_map`: only checks `version` 1 and a `paragraphs` array, then passes the JSON through), the web UI (`parseParagraphMap`, record by record) and the core. Up to 64 MB.",
  "type": "object",
  "required": [
    "version",
    "source_pdf",
    "run_started_at",
    "generator",
    "paragraphs"
  ],
  "properties": {
    "version": {
      "description": "Always 1.",
      "type": "integer",
      "minimum": 0
    },
    "source_pdf": {
      "description": "File name of the original PDF.",
      "type": "string"
    },
    "run_started_at": {
      "description": "ISO 8601 with offset.",
      "type": "string"
    },
    "generator": {
      "description": "`pdf-translate <version>`.",
      "type": "string"
    },
    "paragraphs": {
      "description": "Sorted by page, then by the index in the id.",
      "type": "array",
      "items": {
        "$ref": "#/definitions/ParagraphRecord"
      }
    },
    "book_rev": {
      "description": "May be absent (then 0): commit count of a book translated in parts, equal to `result.json` `book_rev` when both files belong to the same commit.",
      "type": "integer",
      "minimum": 0
    }
  },
  "definitions": {
    "ParagraphRecord": {
      "type": "object",
      "required": [
        "id",
        "page",
        "kind",
        "src_box",
        "dst_boxes",
        "src_text",
        "dst_text",
        "source_key",
        "src_raw",
        "dst_raw"
      ],
      "properties": {
        "id": {
          "description": "`p<page>-<index, 2 digits>-<6 hex of the source text hash>`.",
          "type": "string"
        },
        "page": {
          "description": "1-based.",
          "type": "integer",
          "minimum": 1
        },
        "kind": {
          "type": "string",
          "enum": [
            "body",
            "toc",
            "image"
          ]
        },
        "layout_label": {
          "description": "Always written since 2026-11-24 (missing before): BabelDOC layout label (`title`, `text`, `caption`...); null for `toc` and `image`, and when BabelDOC gave none.",
          "type": [
            "string",
            "null"
          ]
        },
        "src_box": {
          "$ref": "#/definitions/Box4"
        },
        "dst_boxes": {
          "type": "array",
          "items": {
            "$ref": "#/definitions/Box4"
          }
        },
        "src_text": {
          "type": "string"
        },
        "dst_text": {
          "description": "Readable translation (style tags removed, placeholders replaced).",
          "type": "string"
        },
        "source_key": {
          "type": "string"
        },
        "src_raw": {
          "description": "Source text exactly as the proxy received it (with placeholders).",
          "type": "string"
        },
        "dst_raw": {
          "description": "Raw translation with placeholders: what the app's editor shows.",
          "type": "string"
        }
      }
    },
    "Box4": {
      "description": "Normalized rectangle [x0, y0, x1, y1] in 0..1 of the unrotated CropBox, origin top left, 5 decimals.",
      "type": "array",
      "items": {
        "type": "number"
      },
      "minItems": 4,
      "maxItems": 4
    }
  }
};

export const ParagraphMapFileSchema = z.fromJSONSchema(ParagraphMapFileJsonSchema) as z.ZodType<ParagraphMapFile>;

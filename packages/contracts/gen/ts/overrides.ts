// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
// Types of overrides.schema.json, and `OverridesFileSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * `<out>/overrides.json`: the user's translation of single paragraphs, applied by the core on every run. Written by the app (Rust `save_overrides`, keys sorted, compact JSON plus a newline); read by Rust (strict), the web UI (`sanitizeOverrides`, item by item) and the core (`edits.load_overrides`, item by item: a malformed item is reported in `override_rejected`).
 */
export interface OverridesFile {
  /**
   * Format version, always 1.
   */
  version: number;
  /**
   * Paragraph id (from `paragraphs.json`, non-empty) to its override.
   */
  items: {
    [k: string]: OverrideItem | undefined;
  };
}
/**
 * This interface was referenced by `OverridesFile`'s JSON-Schema
 * via the `definition` "OverrideItem".
 */
export interface OverrideItem {
  /**
   * Key of the source text the proxy receives (`memory.source_key`), from the paragraph's `source_key`; non-empty.
   */
  source_key: string;
  /**
   * Source text, only for people reading the file.
   */
  src_text: string;
  /**
   * Raw translation (keeps the `{vN}` placeholders and `<style>` tags), checked by `review.override_problem`.
   */
  translation: string;
}

/** overrides.schema.json, with references to other schema files inlined. */
export const OverridesFileJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://pdf-translate.invalid/contracts/overrides.schema.json",
  "title": "OverridesFile",
  "description": "`<out>/overrides.json`: the user's translation of single paragraphs, applied by the core on every run. Written by the app (Rust `save_overrides`, keys sorted, compact JSON plus a newline); read by Rust (strict), the web UI (`sanitizeOverrides`, item by item) and the core (`edits.load_overrides`, item by item: a malformed item is reported in `override_rejected`).",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "version",
    "items"
  ],
  "properties": {
    "version": {
      "description": "Format version, always 1.",
      "type": "integer",
      "minimum": 0,
      "maximum": 4294967295
    },
    "items": {
      "description": "Paragraph id (from `paragraphs.json`, non-empty) to its override.",
      "type": "object",
      "additionalProperties": {
        "$ref": "#/definitions/OverrideItem"
      }
    }
  },
  "definitions": {
    "OverrideItem": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "source_key",
        "src_text",
        "translation"
      ],
      "properties": {
        "source_key": {
          "description": "Key of the source text the proxy receives (`memory.source_key`), from the paragraph's `source_key`; non-empty.",
          "type": "string"
        },
        "src_text": {
          "description": "Source text, only for people reading the file.",
          "type": "string"
        },
        "translation": {
          "description": "Raw translation (keeps the `{vN}` placeholders and `<style>` tags), checked by `review.override_problem`.",
          "type": "string"
        }
      }
    }
  }
};

export const OverridesFileSchema = z.fromJSONSchema(OverridesFileJsonSchema) as z.ZodType<OverridesFile>;

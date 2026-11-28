// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
// Types of translations.schema.json, and `TranslationMemoryFileSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * `<out>/translations.json`, the translation memory (`memory.TranslationMemory.save`): source text the proxy received to its final translation. Written by the core (atomic, compact); read by the core (`load`: whole file refused on another version, model or source language; items that are not two strings are dropped one by one) and by Rust (`load_rebuild_baseline`, read only: `version` 1, then `out` of each item, other items dropped).
 */
export interface TranslationMemoryFile {
  /**
   * Always 1.
   */
  version: number;
  /**
   * Always written: model that produced the translations; may be null.
   */
  model: string | null;
  /**
   * Always written since 2026-11-27; missing before (then English).
   */
  source_lang?: "en" | "ja";
  /**
   * `source_key` to its entry.
   */
  items: {
    [k: string]: MemoryItem | undefined;
  };
}
/**
 * This interface was referenced by `TranslationMemoryFile`'s JSON-Schema
 * via the `definition` "MemoryItem".
 */
export interface MemoryItem {
  /**
   * Source text as received, stripped.
   */
  src: string;
  /**
   * Final translation (after review and guards).
   */
  out: string;
}

/** translations.schema.json, with references to other schema files inlined. */
export const TranslationMemoryFileJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://pdf-translate.invalid/contracts/translations.schema.json",
  "title": "TranslationMemoryFile",
  "description": "`<out>/translations.json`, the translation memory (`memory.TranslationMemory.save`): source text the proxy received to its final translation. Written by the core (atomic, compact); read by the core (`load`: whole file refused on another version, model or source language; items that are not two strings are dropped one by one) and by Rust (`load_rebuild_baseline`, read only: `version` 1, then `out` of each item, other items dropped).",
  "type": "object",
  "required": [
    "version",
    "model",
    "items"
  ],
  "properties": {
    "version": {
      "description": "Always 1.",
      "type": "integer",
      "minimum": 0
    },
    "model": {
      "description": "Always written: model that produced the translations; may be null.",
      "type": [
        "string",
        "null"
      ]
    },
    "source_lang": {
      "description": "Always written since 2026-11-27; missing before (then English).",
      "type": "string",
      "enum": [
        "en",
        "ja"
      ]
    },
    "items": {
      "description": "`source_key` to its entry.",
      "type": "object",
      "additionalProperties": {
        "$ref": "#/definitions/MemoryItem"
      }
    }
  },
  "definitions": {
    "MemoryItem": {
      "type": "object",
      "required": [
        "src",
        "out"
      ],
      "properties": {
        "src": {
          "description": "Source text as received, stripped.",
          "type": "string"
        },
        "out": {
          "description": "Final translation (after review and guards).",
          "type": "string"
        }
      }
    }
  }
};

export const TranslationMemoryFileSchema = z.fromJSONSchema(TranslationMemoryFileJsonSchema) as z.ZodType<TranslationMemoryFile>;

// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @pdf-translate/contracts`.
// Types of glossary-user-applied.schema.json, and `AppliedGlossaryFileSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * `<out>/glossary-user.applied.json`: snapshot of `glossary-user.csv` at the last successful run (`edits.save_applied`, indent 1), so that the next rebuild knows which terms changed. Read by the core (`edits.load_applied`: items without both keys dropped) and by Rust (`load_rebuild_baseline`, read only, same rule).
 */
export interface AppliedGlossaryFile {
  [k: string]: AppliedTerm | undefined;
}
/**
 * Keyed by the normalized source term (`glossary.norm`).
 *
 * This interface was referenced by `AppliedGlossaryFile`'s JSON-Schema
 * via the `definition` "AppliedTerm".
 */
export interface AppliedTerm {
  source: string;
  target: string;
}

/** glossary-user-applied.schema.json, with references to other schema files inlined. */
export const AppliedGlossaryFileJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://pdf-translate.invalid/contracts/glossary-user-applied.schema.json",
  "title": "AppliedGlossaryFile",
  "description": "`<out>/glossary-user.applied.json`: snapshot of `glossary-user.csv` at the last successful run (`edits.save_applied`, indent 1), so that the next rebuild knows which terms changed. Read by the core (`edits.load_applied`: items without both keys dropped) and by Rust (`load_rebuild_baseline`, read only, same rule).",
  "type": "object",
  "additionalProperties": {
    "$ref": "#/definitions/AppliedTerm"
  },
  "definitions": {
    "AppliedTerm": {
      "description": "Keyed by the normalized source term (`glossary.norm`).",
      "type": "object",
      "required": [
        "source",
        "target"
      ],
      "properties": {
        "source": {
          "type": "string"
        },
        "target": {
          "type": "string"
        }
      }
    }
  }
};

export const AppliedGlossaryFileSchema = z.fromJSONSchema(AppliedGlossaryFileJsonSchema) as z.ZodType<AppliedGlossaryFile>;

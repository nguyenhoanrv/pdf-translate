// generated — do not edit. Source: packages/contracts/schema/; regenerate with `npm run gen --workspace @twinlex/contracts`.
// Types of assist-event.schema.json, and `AssistEventSchema`: a zod validator built from the same schema. The validator checks the shape
// only; the hand-written readers of the app keep their own handling of bad data. The cast is checked by the corpus
// tests of packages/contracts, which run every corpus file through this validator and through ajv.
import * as z from "zod";

/**
 * One stdout line of `twinlex assist --stdio` (`assist.serve`); logs go to stderr. A line is either outside any question (`ready`, a session `error` with no `id`) or one AG-UI event of the question `id`, wrapped in an envelope because several questions share one stdout and AG-UI text events carry no run id. This schema describes the envelope only; the AG-UI event inside is checked with `ag-ui-protocol` (core) and `@ag-ui/core` (UI). Rust (`assist.rs`) parses each line as a `serde_json::Value`, reads only `id`, `event.type` and `event.code`, and forwards it on `assist://event`; it also writes `RUN_ERROR` lines of its own (process gone, Stop before the question reached the core).
 */
export type AssistEvent = ReadyEvent | SessionErrorEvent | RunEventLine;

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
/**
 * An error of the session or of a line that could not be tied to a question (not JSON, too large, no id).
 */
export interface SessionErrorEvent {
  type: "error";
  message: string;
}
/**
 * One AG-UI event of a question. A question is one run: `RUN_STARTED`, `TEXT_MESSAGE_START`, `TEXT_MESSAGE_CONTENT`..., `TEXT_MESSAGE_END`, then exactly one of `RUN_FINISHED` (`result.usage`) or `RUN_ERROR` (`code`). Only those two end a question.
 */
export interface RunEventLine {
  /**
   * Request id of the question (also the AG-UI `runId`).
   */
  id: string;
  event: AgUiEvent;
}
/**
 * An AG-UI event: camelCase keys, `type` in SCREAMING_SNAKE_CASE (`RUN_STARTED`, `TEXT_MESSAGE_CONTENT`, `RUN_ERROR`...). `RUN_ERROR.code` is `cancelled` (the user pressed Stop: what has arrived is kept), `interrupted` (the process stopped or was restarted: nothing is kept), or an error of the question (`bad_request`, `busy`, `timeout`, `llm`, `internal`).
 */
export interface AgUiEvent {
  type: string;
}

/** assist-event.schema.json, with references to other schema files inlined. */
export const AssistEventJsonSchema: z.core.JSONSchema.JSONSchema = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://twinlex.invalid/contracts/assist-event.schema.json",
  "title": "AssistEvent",
  "description": "One stdout line of `twinlex assist --stdio` (`assist.serve`); logs go to stderr. A line is either outside any question (`ready`, a session `error` with no `id`) or one AG-UI event of the question `id`, wrapped in an envelope because several questions share one stdout and AG-UI text events carry no run id. This schema describes the envelope only; the AG-UI event inside is checked with `ag-ui-protocol` (core) and `@ag-ui/core` (UI). Rust (`assist.rs`) parses each line as a `serde_json::Value`, reads only `id`, `event.type` and `event.code`, and forwards it on `assist://event`; it also writes `RUN_ERROR` lines of its own (process gone, Stop before the question reached the core).",
  "type": "object",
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
      "title": "SessionErrorEvent",
      "description": "An error of the session or of a line that could not be tied to a question (not JSON, too large, no id).",
      "type": "object",
      "required": [
        "type",
        "message"
      ],
      "properties": {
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
      "title": "RunEventLine",
      "description": "One AG-UI event of a question. A question is one run: `RUN_STARTED`, `TEXT_MESSAGE_START`, `TEXT_MESSAGE_CONTENT`..., `TEXT_MESSAGE_END`, then exactly one of `RUN_FINISHED` (`result.usage`) or `RUN_ERROR` (`code`). Only those two end a question.",
      "type": "object",
      "required": [
        "id",
        "event"
      ],
      "properties": {
        "id": {
          "description": "Request id of the question (also the AG-UI `runId`).",
          "type": "string"
        },
        "event": {
          "$ref": "#/definitions/AgUiEvent"
        }
      }
    }
  ],
  "definitions": {
    "AgUiEvent": {
      "description": "An AG-UI event: camelCase keys, `type` in SCREAMING_SNAKE_CASE (`RUN_STARTED`, `TEXT_MESSAGE_CONTENT`, `RUN_ERROR`...). `RUN_ERROR.code` is `cancelled` (the user pressed Stop: what has arrived is kept), `interrupted` (the process stopped or was restarted: nothing is kept), or an error of the question (`bad_request`, `busy`, `timeout`, `llm`, `internal`).",
      "type": "object",
      "required": [
        "type"
      ],
      "properties": {
        "type": {
          "type": "string"
        }
      }
    }
  }
};

export const AssistEventSchema = z.fromJSONSchema(AssistEventJsonSchema) as z.ZodType<AssistEvent>;

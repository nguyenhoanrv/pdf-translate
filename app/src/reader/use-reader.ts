import { useSyncExternalStore } from "react";
import type { Reader, ReaderSnapshot } from "../pdf/reader";
import type { SearchSnapshot } from "../pdf/search";

const EMPTY_READER: ReaderSnapshot = { page: 0, pages: 0, scale: 1, syncOn: true, docs: 0 };
const EMPTY_SEARCH: SearchSnapshot = { query: "", pane: "right", current: 0, total: 0, status: "idle", results: [], active: -1 };
const none = () => () => undefined;

export const useReaderSnapshot = (reader: Reader | null): ReaderSnapshot =>
  useSyncExternalStore(reader?.subscribe ?? none, reader?.getSnapshot ?? (() => EMPTY_READER));

export const useSearchSnapshot = (reader: Reader | null): SearchSnapshot =>
  useSyncExternalStore(reader?.search.subscribe ?? none, reader?.search.getSnapshot ?? (() => EMPTY_SEARCH));

// Dữ liệu cho hộp Dịch của một cuốn sách: chương (từ mục lục của bản gốc ở khung trái), số chữ từng trang (đếm bằng pdf.js
// trên bản gốc), tập trang đã dịch và đang chờ. Mọi thứ gắn với tài liệu đang mở: đổi tài liệu, hay nạp lại sau dịch thêm hoặc
// dựng lại, thì chương và số chữ được tính lại.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { buildChapters, type Chapter } from "../pdf/chapters";
import { loadOutline } from "../pdf/outline";
import { emptySet, parseSpec, union, type PageSet } from "../pdf/page-set";
import type { Reader } from "../pdf/reader";
import type { Segment } from "../translate/client";
import { detectPages, NO_COUNTS, scriptCounts, type Detection, type ScriptCounts } from "../translate/source-lang";
import { pendingPagesFor, type QueueState } from "../state/queue";
import type { Translation } from "../state/store";

export interface BookView {
  /** Số trang của bản gốc; 0 khi chưa mở gì. */
  numPages: number;
  chapters: Chapter[];
  /** Các trang đã dịch (bản dịch đang mở) và các trang đã có trong hàng đợi. */
  translated: PageSet;
  queued: PageSet;
  segments: Segment[];
  /** Số chữ của một trang (từ 1) theo bộ đếm duy nhất của app; null khi chưa đếm xong. */
  chars(page: number): number | null;
  /** Yêu cầu đếm chữ các trang này (bỏ qua trang đã đếm). */
  request(pages: PageSet): void;
  /** Đổi mỗi khi có thêm số đếm, để giao diện tính lại ước tính. */
  version: number;
  /** Ngôn ngữ nguồn đoán từ chữ pdf.js của các trang đã đếm (cùng luật với lõi); `lang` null khi chưa đủ chữ. */
  detected: Detection;
}

export const COUNT_CONCURRENCY = 6;

/** Số chữ của một trang: tổng độ dài các đoạn chữ pdf.js đọc được (bộ đếm duy nhất của app cho ước tính). */
export async function countPage(doc: PDFDocumentProxy, page: number): Promise<number> {
  return (await countPageText(doc, page)).chars;
}

/** Số chữ của một trang cùng số chữ theo hệ chữ (kana, kanji, Latin) trên chính chữ đó, để đoán ngôn ngữ nguồn mà không đọc lại trang. */
export async function countPageText(doc: PDFDocumentProxy, page: number): Promise<{ chars: number; script: ScriptCounts }> {
  const content = await (await doc.getPage(page)).getTextContent();
  const text = content.items.map((item) => ("str" in item ? item.str : "")).join("");
  return { chars: content.items.reduce((n, item) => n + ("str" in item ? item.str.length : 0), 0), script: scriptCounts(text) };
}

export function useBookPlan(reader: Reader | null, translation: Translation | null, queue: QueueState, pdf: string | null): BookView {
  const snap = useSyncExternalStore(reader?.subscribe ?? NO_SUBSCRIBE, reader?.getSnapshot ?? NO_SNAPSHOT);
  const doc = reader?.left.doc ?? null;
  const numPages = doc ? snap.pages || doc.numPages : 0;
  const stamp = `${translation?.result.out_dir ?? ""}#${translation?.date ?? ""}`;

  const [chapters, setChapters] = useState<Chapter[]>([]);
  useEffect(() => {
    let stale = false;
    setChapters([]);
    if (doc) {
      void loadOutline(doc)
        .then((outline) => stale || setChapters(buildChapters(outline, doc.numPages)))
        .catch((error) => console.warn("Không đọc được mục lục của bản gốc:", error));
    }
    return () => {
      stale = true;
    };
  }, [doc, snap.docs, stamp]);

  // Cache số chữ theo trang, của tài liệu và bản dịch hiện tại.
  const cache = useRef({ key: "", doc: null as PDFDocumentProxy | null, counts: new Map<number, number>(), scripts: new Map<number, ScriptCounts>(), pending: new Set<number>() });
  const [version, setVersion] = useState(0);
  if (cache.current.doc !== doc || cache.current.key !== stamp) cache.current = { key: stamp, doc, counts: new Map(), scripts: new Map(), pending: new Set() };

  const request = useCallback(
    (pages: PageSet) => {
      const state = cache.current;
      if (!state.doc) return;
      const wanted: number[] = [];
      for (const [a, b] of pages)
        for (let p = a; p <= b; p++) if (!state.counts.has(p) && !state.pending.has(p)) wanted.push(p);
      if (!wanted.length) return;
      wanted.forEach((p) => state.pending.add(p));
      const target = state.doc;
      let next = 0;
      const worker = async () => {
        while (next < wanted.length && cache.current === state) {
          const page = wanted[next++];
          try {
            const counted = await countPageText(target, page);
            state.scripts.set(page, counted.script);
            state.counts.set(page, counted.chars);
          } catch {
            state.counts.set(page, 0); // trang không đọc được chữ: tính như trang ảnh
          }
          state.pending.delete(page);
          if (next % 10 === 0) setVersion((v) => v + 1);
        }
      };
      void Promise.all(Array.from({ length: Math.min(COUNT_CONCURRENCY, wanted.length) }, worker)).then(() => cache.current === state && setVersion((v) => v + 1));
    },
    // cache.current đổi theo doc và stamp
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, stamp],
  );

  const translated = useMemo<PageSet>(() => {
    if (!translation || !numPages) return emptySet;
    try {
      return parseSpec(translation.result.pages ?? null, numPages);
    } catch {
      return emptySet;
    }
  }, [translation, numPages]);

  const queued = useMemo<PageSet>(() => {
    if (!pdf || !numPages) return emptySet;
    return pendingPagesFor(queue, pdf).reduce<PageSet>((acc, job) => {
      try {
        return union(acc, parseSpec(job.pages, numPages));
      } catch {
        return acc;
      }
    }, emptySet);
  }, [queue, pdf, numPages]);

  const chars = useCallback((page: number) => cache.current.counts.get(page) ?? null, [version, doc, stamp]); // eslint-disable-line react-hooks/exhaustive-deps

  const detected = useMemo(
    () => detectPages([...cache.current.counts].sort(([a], [b]) => a - b).map(([page, n]) => ({ chars: n, script: cache.current.scripts.get(page) ?? NO_COUNTS }))),
    // cache.current đổi theo doc và stamp; `version` đổi khi có thêm số đếm
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, doc, stamp],
  );

  return useMemo(
    () => ({ numPages, chapters, translated, queued, segments: translation?.result.segments ?? [], chars, request, version, detected }),
    [numPages, chapters, translated, queued, translation, chars, request, version, detected],
  );
}

const NO_SUBSCRIBE = () => () => undefined;
const EMPTY_SNAPSHOT = { page: 0, pages: 0, scale: 1, syncOn: true, docs: 0 };
const NO_SNAPSHOT = () => EMPTY_SNAPSHOT;

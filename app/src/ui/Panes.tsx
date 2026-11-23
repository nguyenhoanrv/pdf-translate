import { readFile } from "@tauri-apps/plugin-fs";
import { useEffect, useRef } from "react";
import { Reader } from "../pdf/reader";
import { useAppState, useDispatch } from "../state/store";
import { translationTag } from "./use-reading";

/** Một khung khi chỉ có bản gốc (hoặc bản dual), hai khung cuộn đồng bộ khi có bản dịch. */
export function Panes({ onReader }: { onReader: (reader: Reader | null) => void }) {
  const { doc, translation, view, resumePage } = useAppState();
  const dispatch = useDispatch();
  const leftEl = useRef<HTMLDivElement>(null);
  const rightEl = useRef<HTMLDivElement>(null);
  const reader = useRef<Reader | null>(null);

  const leftPath = view === "dual" && translation?.dual ? translation.dual : (doc?.path ?? null);
  const rightPath = view === "split" ? (translation?.mono ?? null) : null;
  // Dịch lại ghi đè cùng tên file: ngày dịch nằm trong khóa để khung mở lại bản mới (bản gốc thì không cần mở lại).
  const leftKey = view === "dual" && translation?.dual ? `${leftPath}#${translation.date}` : leftPath;
  const rightTag = rightPath ? translationTag(rightPath, translation?.date) : null;

  useEffect(() => {
    if (!leftEl.current || !rightEl.current) return;
    const r = new Reader(leftEl.current, rightEl.current);
    reader.current = r;
    onReader(r);
    return () => {
      r.destroy();
      reader.current = null;
      onReader(null);
    };
    // onReader là setter ổn định của App
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const read = async (path: string | null) => (path ? await readFile(path) : null);
  // Đường dẫn đang mở ở khung trái: mở lại đúng file đó (bản song ngữ vừa dịch lại hay dựng lại) thì giữ trang đang đọc.
  const leftOpened = useRef<string | null>(null);

  useEffect(() => {
    const r = reader.current;
    if (!r) return;
    let current = true;
    const keep = leftOpened.current === leftPath && r.left.doc ? r.left.viewer.currentPageNumber : null;
    void (async () => {
      try {
        const bytes = await read(leftPath);
        if (!current) return;
        await r.openLeft(bytes, resumePage ?? keep);
        leftOpened.current = leftPath;
        if (resumePage) dispatch({ type: "resume_page_used" });
      } catch (error) {
        if (current) dispatch({ type: "set_error", message: `Không mở được ${leftPath}: ${String(error)}` });
      }
    })();
    return () => {
      current = false;
    };
    // resumePage chỉ có nghĩa lúc đổi chế độ xem, không phải lý do để mở lại file
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leftKey, dispatch]);

  useEffect(() => {
    const r = reader.current;
    if (!r) return;
    let current = true;
    void (async () => {
      try {
        const bytes = await read(rightPath);
        if (!current) return;
        await r.openRight(bytes, rightTag);
      } catch (error) {
        if (current) dispatch({ type: "set_error", message: `Không mở được ${rightPath}: ${String(error)}` });
      }
    })();
    return () => {
      current = false;
    };
    // rightTag đã gồm rightPath
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rightTag, dispatch]);

  return (
    <main className={`panes absolute inset-0 grid ${rightPath !== null ? "grid-cols-2" : "grid-cols-1"}`} data-split={rightPath !== null}>
      <section className="pane relative min-w-0" aria-label={rightPath ? "Bản gốc" : "Tài liệu"}>
        <div className="pdf-container absolute inset-0 overflow-auto" ref={leftEl} />
      </section>
      <section className="pane relative min-w-0" aria-label="Bản dịch" hidden={rightPath === null}>
        <div className="pdf-container absolute inset-0 overflow-auto" ref={rightEl} />
      </section>
    </main>
  );
}

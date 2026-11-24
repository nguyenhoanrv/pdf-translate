import { readFile } from "@tauri-apps/plugin-fs";
import { useEffect, useRef } from "react";
import { Reader } from "../pdf/reader";
import type { NarrowPane } from "../shell/title-bar";
import { useAppState, useDispatch } from "../state/store";
import { translationTag } from "../ui/use-reading";
import { SplitView } from "./split-view";

interface Props {
  onReader: (reader: Reader | null) => void;
  /** Cửa sổ hẹp: chỉ hiện khung `pane`. */
  narrow: boolean;
  pane: NarrowPane;
  onPane(pane: NarrowPane): void;
}

/** Một khung khi chỉ có bản gốc (hoặc bản dual), hai khung cuộn đồng bộ khi có bản dịch. */
export function Panes({ onReader, narrow, pane, onPane }: Props) {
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

  const split = rightPath !== null;
  const single = narrow && split;
  const shown: NarrowPane = single ? pane : "src";

  // Bề rộng của một khung đổi (kéo vạch chia, mở thanh bên, Tập trung, đổi cỡ cửa sổ): mỗi khung vừa lại theo bề rộng của nó.
  // Gộp các lần liên tiếp.
  useEffect(() => {
    if (typeof ResizeObserver === "undefined" || !leftEl.current || !rightEl.current) return;
    let timer = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void reader.current?.relayout(), 120);
    });
    observer.observe(leftEl.current);
    observer.observe(rightEl.current);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  // Một khung: chuyển khung thì khung mới tới đúng chỗ đang đọc ở khung cũ (kể cả khi tắt cuộn đồng bộ).
  const lastShown = useRef(shown);
  useEffect(() => {
    const r = reader.current;
    const from = lastShown.current;
    lastShown.current = shown;
    if (!r || from === shown || !r.left.doc || !r.right.doc) return;
    const [leader, follower] = shown === "dst" ? [r.left, r.right] : [r.right, r.left];
    r.sync.align(leader, follower);
  }, [shown]);

  // Một khung: nhảy tới highlight của bên đang ẩn (danh sách ghi chú) thì chuyển sang bên đó.
  const onPaneRef = useRef(onPane);
  onPaneRef.current = onPane;
  useEffect(() => {
    const r = reader.current;
    if (!r || !single) return;
    return r.overlay.onJump((side) => onPaneRef.current(side));
  }, [single]);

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

  const section = (side: NarrowPane, ref: React.RefObject<HTMLDivElement | null>, label: string) => (
    <section className="relative h-full min-w-0 bg-desk" aria-label={label} inert={(side === "dst" && !split) || (single && shown !== side)}>
      <div className="absolute inset-0 overflow-auto" data-pane-scroll={side} ref={ref} />
    </section>
  );

  return (
    <SplitView
      split={split}
      narrow={narrow}
      pane={shown}
      onSwipe={(direction) => onPane(direction === "next" ? "dst" : "src")}
      left={section("src", leftEl, split ? "Bản gốc" : "Tài liệu")}
      right={section("dst", rightEl, "Bản dịch")}
    />
  );
}

import { readFile } from "@tauri-apps/plugin-fs";
import { useEffect, useRef, useState } from "react";
import { Reader } from "../pdf/reader";
import type { NarrowPane } from "../shell/title-bar";
import type { QueueJob } from "../state/queue";
import { useAppState, useDispatch } from "../state/store";
import { baseName } from "../translate/client";
import { translationTag } from "./use-reading";
import { PaneHead, translationDetail } from "./pane-head";
import { sourceLangOf } from "../translate/source-lang";
import { announceResume, resumePageOf, usePageReport } from "./resume-reading";
import { SplitView, toggleSolo, twoPanes, type Solo } from "./split-view";
import { TranslatedPaneState, translatedPaneViewOf } from "./translated-pane-state";

interface Props {
  onReader: (reader: Reader | null) => void;
  /** Cửa sổ hẹp: chỉ hiện khung `pane`. */
  narrow: boolean;
  pane: NarrowPane;
  onPane(pane: NarrowPane): void;
  /** Xem riêng một bên ở cửa sổ rộng (bên gọi đã bỏ qua khi chỉ có một khung hay cửa sổ hẹp). */
  solo: Solo;
  onSolo(solo: Solo): void;
  /** Chế độ Tập trung: đầu khung mờ đi. */
  focus?: boolean;
  /** Trang đang đọc của bản gốc đổi (ghi vào Thư viện). */
  onReportPage(page: number): void;
  /** Khung bản dịch khi chưa có bản dịch: mở hộp thoại Dịch, Thử lại job lỗi, Mở Cài đặt, Xem nhật ký. */
  onTranslate(): void;
  onRetry(id: string): void;
  onOpenSettings(): void;
  onShowLog(job: QueueJob): void;
}

/**
 * Hai khung (bản gốc và bản dịch) cuộn đồng bộ, mỗi khung có đầu khung. Chưa có bản dịch thì khung bản dịch báo trạng thái (chưa dịch, đang
 * dịch, đang chờ, lỗi). Chế độ Song ngữ là một khung mở bản dual của lõi, dùng đầu khung bản dịch.
 */
export function Panes({ onReader, narrow, pane, onPane, solo, onSolo, focus = false, onReportPage, onTranslate, onRetry, onOpenSettings, onShowLog }: Props) {
  const state = useAppState();
  const { doc, translation, view, resumePage, recents } = state;
  const dispatch = useDispatch();
  const leftEl = useRef<HTMLDivElement>(null);
  const rightEl = useRef<HTMLDivElement>(null);
  const reader = useRef<Reader | null>(null);
  const [mounted, setMounted] = useState<Reader | null>(null);
  /** Khung trái đã mở xong bản gốc (kể cả nhảy tới trang đọc lần trước): từ lúc này mới ghi trang đang đọc. */
  const [sourceReady, setSourceReady] = useState(false);
  /** Tài liệu đã được xét "đọc tiếp" (chỉ một lần mỗi lần mở tài liệu). */
  const resumedDoc = useRef<string | null>(null);
  const recentsRef = useRef(recents);
  recentsRef.current = recents;

  const leftPath = view === "dual" && translation?.dual ? translation.dual : (doc?.path ?? null);
  const rightPath = view === "split" ? (translation?.mono ?? null) : null;
  // Dịch lại ghi đè cùng tên file: ngày dịch nằm trong khóa để khung mở lại bản mới (bản gốc thì không cần mở lại).
  const leftKey = view === "dual" && translation?.dual ? `${leftPath}#${translation.date}` : leftPath;
  const rightTag = rightPath ? translationTag(rightPath, translation?.date) : null;

  useEffect(() => {
    if (!leftEl.current || !rightEl.current) return;
    const r = new Reader(leftEl.current, rightEl.current);
    reader.current = r;
    setMounted(r);
    onReader(r);
    return () => {
      r.destroy();
      reader.current = null;
      setMounted(null);
      onReader(null);
    };
    // onReader là setter ổn định của App
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const paneView = translatedPaneViewOf(state);
  // Chưa có bản dịch: vẫn hai khung, khung bản dịch báo trạng thái. Có bản dịch mà không có bản mono (chỉ dual) thì một khung như trước.
  const split = twoPanes(view, translation);
  const single = narrow && split;
  /** Chỉ một khung hiện (cửa sổ hẹp hay đang xem riêng một bên): khung đó; hai khung thì "src". */
  const oneShown = single || (split && solo !== null);
  const shown: NarrowPane = single ? pane : split && solo ? solo : "src";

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

  // Một khung (kể cả về hai khung từ chỉ bản dịch): chuyển khung thì khung mới tới đúng chỗ đang đọc ở khung cũ (kể cả khi tắt cuộn đồng bộ).
  // Từ hai khung sang chỉ một bên thì không: cả hai khung đang hiện, khung được chọn giữ nguyên chỗ của nó.
  const lastShown = useRef({ shown, one: oneShown });
  useEffect(() => {
    const r = reader.current;
    const from = lastShown.current;
    lastShown.current = { shown, one: oneShown };
    if (!r || !from.one || from.shown === shown || !r.left.doc || !r.right.doc) return;
    const [leader, follower] = shown === "dst" ? [r.left, r.right] : [r.right, r.left];
    r.sync.align(leader, follower);
  }, [shown, oneShown]);

  // Một khung: nhảy tới highlight của bên đang ẩn (danh sách ghi chú) thì chuyển sang bên đó.
  const onPaneRef = useRef(single ? onPane : onSolo);
  onPaneRef.current = single ? onPane : onSolo;
  useEffect(() => {
    const r = reader.current;
    if (!r || !oneShown) return;
    return r.overlay.onJump((side) => onPaneRef.current(side));
  }, [oneShown]);

  const read = async (path: string | null) => (path ? await readFile(path) : null);
  // Đường dẫn đang mở ở khung trái: mở lại đúng file đó (bản song ngữ vừa dịch lại hay dựng lại) thì giữ trang đang đọc.
  const leftOpened = useRef<string | null>(null);

  useEffect(() => {
    const r = reader.current;
    if (!r) return;
    let current = true;
    const keep = leftOpened.current === leftPath && r.left.doc ? r.left.viewer.currentPageNumber : null;
    const source = view === "split" && !!doc && leftPath === doc.path;
    // mở tài liệu lần đầu (không phải đổi chế độ xem hay mở lại bản dual): tới trang đọc lần trước
    const resume = source && doc && resumedDoc.current !== doc.path && resumePage === null ? resumePageOf(recentsRef.current, doc.path) : null;
    if (doc) resumedDoc.current = doc.path;
    setSourceReady(false);
    void (async () => {
      try {
        const bytes = await read(leftPath);
        if (!current) return;
        await r.openLeft(bytes, resumePage ?? resume ?? keep);
        leftOpened.current = leftPath;
        if (resumePage) dispatch({ type: "resume_page_used" });
        if (!current) return;
        if (resume && r.left.viewer.currentPageNumber === resume) announceResume(resume, () => r.goToPage(1));
        setSourceReady(source && !!bytes);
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

  usePageReport(mounted, sourceReady && view === "split", onReportPage);

  // Song ngữ (một khung mở bản dual) dùng đầu khung bản dịch
  const headOf = (side: NarrowPane): NarrowPane => (side === "src" && view === "dual" && translation?.dual ? "dst" : side);
  const detailOf = (side: NarrowPane) => (side === "src" ? (doc ? baseName(doc.path) : null) : translation ? translationDetail(translation.result.model, translation.date) : null);

  // Nút xem riêng: một khung sẵn (Song ngữ, chỉ có bản dual) thì nút của khung đang hiện bị tắt kèm lý do.
  const soloOf = (side: NarrowPane) =>
    split
      ? { active: solo === side, onToggle: () => onSolo(toggleSolo(solo, side)) }
      : { active: false, disabled: view === "dual" ? "Song ngữ đã là một khung" : "Chỉ có một khung", onToggle: () => undefined };

  const section = (side: NarrowPane, ref: React.RefObject<HTMLDivElement | null>, label: string) => (
    <section className="group/pane flex h-full min-w-0 flex-col bg-desk" aria-label={label} inert={(side === "dst" && !split) || (oneShown && shown !== side)}>
      <PaneHead side={headOf(side)} single={single} detail={detailOf(headOf(side))} focus={focus} solo={single ? undefined : soloOf(side)} sourceLang={sourceLangOf(translation?.result)} />
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0 overflow-auto" data-pane-scroll={side} ref={ref} />
        {side === "dst" && paneView && (
          <div className="absolute inset-0 overflow-auto bg-desk">
            <TranslatedPaneState view={paneView} onTranslate={onTranslate} onRetry={onRetry} onOpenSettings={onOpenSettings} onShowLog={onShowLog} />
          </div>
        )}
      </div>
    </section>
  );

  return (
    <SplitView
      split={split}
      narrow={narrow}
      pane={shown}
      solo={split ? solo : null}
      onSwipe={(direction) => onPane(direction === "next" ? "dst" : "src")}
      left={section("src", leftEl, split ? "Bản gốc" : view === "dual" ? "Bản song ngữ" : "Tài liệu")}
      right={section("dst", rightEl, "Bản dịch")}
    />
  );
}

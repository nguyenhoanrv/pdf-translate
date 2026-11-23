import { readFile } from "@tauri-apps/plugin-fs";
import { useEffect, useLayoutEffect, useRef } from "react";
import { usePanelRef } from "react-resizable-panels";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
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

  // Khung phải co về 0 khi chưa có bản dịch. Phải chạy trước hai effect mở file bên dưới để container đã có bề rộng thật
  // trước khi PDF.js tính "page-width".
  const rightPanel = usePanelRef();
  const split = rightPath !== null;
  useLayoutEffect(() => {
    if (split) rightPanel.current?.resize("50%");
    else rightPanel.current?.collapse();
  }, [split, rightPanel]);

  // Bề rộng đổi (kéo xong thanh chia, hoặc thu mở khung phải): áp lại tỉ lệ preset; gộp các lần liên tiếp.
  const relayoutTimer = useRef<number>(0);
  const relayout = () => {
    window.clearTimeout(relayoutTimer.current);
    relayoutTimer.current = window.setTimeout(() => void reader.current?.relayout(), 120);
  };
  useEffect(() => () => window.clearTimeout(relayoutTimer.current), []);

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
    <ResizablePanelGroup orientation="horizontal" className="absolute inset-0" onLayoutChanged={relayout}>
      <ResizablePanel id="left" minSize="20%" defaultSize="100%">
        <section className="relative h-full min-w-0" aria-label={split ? "Bản gốc" : "Tài liệu"}>
          <div className="pdf-container absolute inset-0 overflow-auto" ref={leftEl} />
        </section>
      </ResizablePanel>
      <ResizableHandle className={`pt-ui ${split ? "" : "hidden"}`} disabled={!split} withHandle />
      {/* collapsedThreshold bằng minSize: kéo tay không bao giờ làm sập khung phải; chỉ collapse() trong code mới thu nó về 0 */}
      <ResizablePanel id="right" panelRef={rightPanel} collapsible collapsedSize="0%" minSize="20%" collapsedThreshold="20%" maxSize="80%" defaultSize="0%">
        <section className="relative h-full min-w-0" aria-label="Bản dịch">
          <div className="pdf-container absolute inset-0 overflow-auto" ref={rightEl} />
        </section>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

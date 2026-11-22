import { useEffect, useState } from "react";
import type { Reader } from "../pdf/reader";
import { docJob, docWaiting, useAppState, useDispatch } from "../state/store";
import { activeJob, waitingCount } from "../state/queue";
import { baseName } from "../translate/client";
import { useReaderSnapshot } from "./use-reader";

interface Props {
  reader: Reader | null;
  onOpen(): void;
  onTranslate(): void;
  onCancel(): void;
  onSettings(): void;
  onLibrary(): void;
  onUnqueue(id: string): void;
}

export function Toolbar({ reader, onOpen, onTranslate, onCancel, onSettings, onLibrary, onUnqueue }: Props) {
  const state = useAppState();
  const { doc, translation, view, core, sidebar, queue } = state;
  const dispatch = useDispatch();
  const snap = useReaderSnapshot(reader);
  const [pageText, setPageText] = useState("");
  useEffect(() => setPageText(snap.page ? String(snap.page) : ""), [snap.page]);
  const job = docJob(state);
  const waiting = docWaiting(state);
  const inQueue = waitingCount(queue) + (activeJob(queue) ? 1 : 0);
  const hasPair = translation?.mono != null;

  return (
    <header className="toolbar">
      <button onClick={() => dispatch({ type: "set_sidebar", open: !sidebar.open })} aria-pressed={sidebar.open} disabled={!doc} title="Mục lục, tìm kiếm, thuật ngữ, ghi chú, chat">
        Thanh bên
      </button>
      {translation && (
        <button
          onClick={() => dispatch({ type: "set_sidebar", open: sidebar.open && sidebar.tab === "notes" ? false : true, tab: "notes" })}
          aria-pressed={sidebar.open && sidebar.tab === "notes"}
          title="Danh sách highlight và ghi chú"
        >
          Ghi chú
        </button>
      )}
      {doc && (
        <button onClick={onLibrary} title="Thư viện và hàng đợi dịch">
          Thư viện{inQueue > 0 ? ` · ${inQueue}` : ""}
        </button>
      )}
      <button onClick={onOpen} title="Chọn nhiều file để dịch lần lượt">
        Mở PDF…
      </button>
      {job ? (
        <button className="danger" onClick={onCancel} disabled={job.phase === "cancelling"}>
          {job.phase === "cancelling" ? "Đang dừng…" : "Dừng"}
        </button>
      ) : waiting ? (
        <button onClick={() => onUnqueue(waiting.id)} title="Tài liệu này đang chờ trong hàng đợi">
          Đang chờ · Bỏ khỏi hàng đợi
        </button>
      ) : (
        <button className="primary" onClick={onTranslate} disabled={!doc || core.status !== "ok"} title={core.status === "ok" ? undefined : "Chưa tìm thấy lõi dịch"}>
          {translation ? "Dịch lại…" : "Dịch…"}
        </button>
      )}
      <span className="doc-name" title={doc?.path}>
        {doc ? baseName(doc.path) : "Chưa mở tài liệu"}
      </span>

      <span className="spacer" />

      {translation?.dual && (
        <button onClick={() => dispatch({ type: "set_view", view: view === "dual" ? "split" : "dual", page: snap.page || null })}>
          {view === "dual" ? "Xem gốc và bản dịch" : "Mở bản song ngữ"}
        </button>
      )}
      {hasPair && view === "split" && (
        <label className="check">
          <input type="checkbox" checked={snap.syncOn} onChange={(e) => reader?.setSync(e.target.checked)} />
          Cuộn đồng bộ
        </label>
      )}
      {snap.pages > 0 && (
        <>
          <form
            className="page-jump"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number.parseInt(pageText, 10);
              if (Number.isFinite(n)) reader?.goToPage(n);
              else setPageText(String(snap.page));
            }}
          >
            <label>
              Trang{" "}
              <input inputMode="numeric" value={pageText} onChange={(e) => setPageText(e.target.value)} onBlur={() => setPageText(String(snap.page))} aria-label="Số trang" />
            </label>{" "}
            <span className="page-indicator">/ {snap.pages}</span>
          </form>
          <button onClick={() => reader?.zoomBy(-1)} aria-label="Thu nhỏ">
            −
          </button>
          <button onClick={() => reader?.setZoom("page-width")} title="Vừa chiều rộng">
            {Math.round(snap.scale * 100)}%
          </button>
          <button onClick={() => reader?.zoomBy(1)} aria-label="Phóng to">
            +
          </button>
        </>
      )}
      <button onClick={onSettings} title="Cài đặt (Cmd+,)">
        Cài đặt
      </button>
    </header>
  );
}

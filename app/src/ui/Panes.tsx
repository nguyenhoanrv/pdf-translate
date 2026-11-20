import { readFile } from "@tauri-apps/plugin-fs";
import { useEffect, useRef } from "react";
import { Reader } from "../pdf/reader";
import { useAppState, useDispatch } from "../state/store";

/** Một khung khi chỉ có bản gốc (hoặc bản dual), hai khung cuộn đồng bộ khi có bản dịch. */
export function Panes({ onReader }: { onReader: (reader: Reader | null) => void }) {
  const { doc, translation, view, resumePage } = useAppState();
  const dispatch = useDispatch();
  const leftEl = useRef<HTMLDivElement>(null);
  const rightEl = useRef<HTMLDivElement>(null);
  const reader = useRef<Reader | null>(null);

  const leftPath = view === "dual" && translation?.dual ? translation.dual : (doc?.path ?? null);
  const rightPath = view === "split" ? (translation?.mono ?? null) : null;

  useEffect(() => {
    if (!leftEl.current || !rightEl.current) return;
    const r = new Reader(leftEl.current, rightEl.current);
    reader.current = r;
    onReader(r);
    return () => {
      reader.current = null;
      onReader(null);
    };
    // onReader là setter ổn định của App
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const r = reader.current;
    if (!r) return;
    let current = true;
    const open = async (path: string | null, into: "openLeft" | "openRight") => {
      try {
        const bytes = path ? await readFile(path) : null;
        if (!current) return;
        if (into === "openLeft") {
          await r.openLeft(bytes, resumePage);
          if (resumePage) dispatch({ type: "resume_page_used" });
        } else await r.openRight(bytes);
      } catch (error) {
        if (current) dispatch({ type: "set_error", message: `Không mở được ${path}: ${String(error)}` });
      }
    };
    void open(leftPath, "openLeft");
    void open(rightPath, "openRight");
    return () => {
      current = false;
    };
    // resumePage chỉ có nghĩa lúc đổi chế độ xem, không phải lý do để mở lại file
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leftPath, rightPath, dispatch]);

  return (
    <main className="panes" data-split={rightPath !== null}>
      <section className="pane" aria-label={rightPath ? "Bản gốc" : "Tài liệu"}>
        <div className="pdf-container" ref={leftEl} />
      </section>
      <section className="pane" aria-label="Bản dịch" hidden={rightPath === null}>
        <div className="pdf-container" ref={rightEl} />
      </section>
    </main>
  );
}

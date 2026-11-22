import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useEffect, useRef } from "react";
import { docJob, useAppState } from "../state/store";
import { defaultOutDir } from "../translate/client";

/** Mở thư mục chứa nhật ký trong Finder (chọn sẵn file run.log nếu có). */
export async function revealLog(logPath: string | null, pdfPath: string | null): Promise<void> {
  const target = logPath ?? (pdfPath ? `${defaultOutDir(pdfPath)}/run.log` : null);
  if (target) await revealItemInDir(target);
}

export function LogPanel() {
  const state = useAppState();
  const { doc } = state;
  const job = docJob(state);
  const end = useRef<HTMLDivElement>(null);
  const lines = job?.stderr.length ?? 0;
  // không trả kết quả của scrollIntoView: Chrome mới trả về Promise, React coi đó là hàm dọn và sập
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [lines]);
  if (!job || lines === 0) return null;
  return (
    <details className="log-panel">
      <summary>Nhật ký ({job.stderr.length} dòng)</summary>
      <pre>
        {job.stderr.map((line, i) => (
          <div key={i}>{line}</div>
        ))}
        <div ref={end} />
      </pre>
      <button onClick={() => void revealLog(null, doc?.path ?? null)}>Mở nhật ký trong Finder</button>
    </details>
  );
}

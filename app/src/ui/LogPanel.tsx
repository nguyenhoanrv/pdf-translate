import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useEffect, useRef } from "react";
import { useAppState } from "../state/store";
import { defaultOutDir } from "../translate/client";

/** Mở thư mục chứa nhật ký trong Finder (chọn sẵn file run.log nếu có). */
export async function revealLog(logPath: string | null, pdfPath: string | null): Promise<void> {
  const target = logPath ?? (pdfPath ? `${defaultOutDir(pdfPath)}/run.log` : null);
  if (target) await revealItemInDir(target);
}

export function LogPanel() {
  const { job, doc } = useAppState();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [job.stderr.length]);
  if (job.phase === "idle" || job.stderr.length === 0) return null;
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

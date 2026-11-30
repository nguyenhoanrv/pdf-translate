import { CircleCheck, CircleDashed, CircleX } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type Dispatch, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { INSTALL_COMMAND } from "../shell/use-notice-toasts";
import { modelArg } from "../state/settings";
import type { Action, Settings } from "../state/store";
import type { ConnectionCheck, CoreInfo, EnvCheck, EnvStatus } from "../translate/client";
import { errorText, type OnboardingServices } from "./onboarding-services";

/** Config file states that the "File cấu hình" row treats as no file. */
export const NO_FILE: readonly EnvStatus[] = ["no_file", "not_found", "unreadable"];

type Settled<T> = { ok: true; value: T } | { ok: false; error: string };
const settle = <T,>(p: Promise<T>): Promise<Settled<T>> => p.then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error: errorText(error) }));

/** Results of the three checks; undefined means checking, "skipped" means no connection check because the file, key or core failed. */
interface Results {
  env?: Settled<EnvCheck>;
  core?: Settled<CoreInfo>;
  conn?: Settled<ConnectionCheck> | "skipped";
}

export type RowState = "checking" | "ok" | "error" | "waiting";

export interface CheckRow {
  title: string;
  state: RowState;
  detail: string;
  /** How to fix on failure. */
  fix?: string;
}

export interface CheckOutcome {
  /** All four rows pass. */
  ok: boolean;
  connection: ConnectionCheck | null;
}

const seconds = (s: number) => s.toLocaleString("vi-VN", { maximumFractionDigits: 1 });

/** Wording of a core that cannot be found or run (the core row here, and the catalog of step 1). */
export function coreMissingText(error: string): { detail: string; fix: string } {
  return { detail: `Không tìm thấy lõi dịch pdf-translate. ${error}`, fix: `Cài lõi bằng lệnh ${INSTALL_COMMAND} rồi bấm Kiểm tra lại, hoặc chọn đường dẫn tới lõi.` };
}

/**
 * Four rows from the results: config file and key (`check_env_file`), core (`core_info`), model (`check_connection`). `appMode`: the config file is
 * the app's own (step 1 saves it), so the fixes point back to step 1 instead of editing a file.
 */
export function checkRows(r: Results, envFile: string | null, appMode = false): CheckRow[] {
  const env = r.env;
  const file: CheckRow = !env
    ? { title: "File cấu hình", state: "checking", detail: "Đang kiểm tra…" }
    : !env.ok
      ? { title: "File cấu hình", state: "error", detail: `Không kiểm được file cấu hình: ${env.error}`, fix: appMode ? "Quay lại bước 1 để lưu lại cấu hình model." : "Quay lại bước 1 để chọn lại file." }
      : NO_FILE.includes(env.value.status)
        ? {
            title: "File cấu hình",
            state: "error",
            detail: appMode ? "Cấu hình model của ứng dụng chưa được lưu." : (env.value.message ?? "Chưa có file cấu hình."),
            fix: appMode ? "Quay lại bước 1, nhập key rồi bấm Lưu và kiểm tra." : "Quay lại bước 1 để chọn file cấu hình.",
          }
        : { title: "File cấu hình", state: "ok", detail: envFile ?? "" };
  let key: CheckRow;
  if (!env) key = { title: "Key", state: "checking", detail: "Đang kiểm tra…" };
  else if (file.state !== "ok" || !env.ok) key = { title: "Key", state: "waiting", detail: "Cần file cấu hình trước." };
  else if (env.value.status === "missing_key") {
    const vars = [...new Set(env.value.missing.map((m) => m.keyVar))].join(", ");
    key = appMode
      ? { title: "Key", state: "error", detail: `Chưa lưu key ${vars || "của nhà cung cấp"} cho model ${env.value.model}.`, fix: "Quay lại bước 1, nhập key rồi bấm Lưu và kiểm tra." }
      : { title: "Key", state: "error", detail: env.value.message ?? "File không có key cho model đang chọn.", fix: `Thêm ${vars || "key của nhà cung cấp"} vào file, lưu file rồi bấm Kiểm tra lại.` };
  } else if (env.value.status !== "ok")
    key = {
      title: "Key",
      state: "error",
      detail: env.value.message ?? "Model không hợp lệ.",
      fix: appMode ? "Quay lại bước 1 để sửa tên model, rồi bấm Kiểm tra lại." : "Sửa tên model trong Cài đặt hoặc PDF_TRANSLATE_MODEL trong file cấu hình, rồi bấm Kiểm tra lại.",
    };
  else {
    const unverified = env.value.unverified.length ? ` Không biết biến key của ${env.value.unverified.join(", ")}; lõi sẽ kiểm khi gọi model.` : "";
    key = { title: "Key", state: "ok", detail: `Có key cho model ${env.value.model}. Ứng dụng không đọc giá trị key.${unverified}` };
  }
  const core: CheckRow = !r.core
    ? { title: "Lõi dịch", state: "checking", detail: "Đang tìm lõi…" }
    : r.core.ok
      ? { title: "Lõi dịch", state: "ok", detail: `${r.core.value.command.display} · phiên bản ${r.core.value.version}` }
      : { title: "Lõi dịch", state: "error", ...coreMissingText(r.core.error) };
  const conn = r.conn;
  const model: CheckRow =
    conn === undefined
      ? r.env && r.core
        ? { title: "Model", state: "checking", detail: "Đang gửi một yêu cầu rất ngắn tới model…" }
        : { title: "Model", state: "waiting", detail: "Chờ kiểm file cấu hình và lõi." }
      : conn === "skipped"
        ? { title: "Model", state: "waiting", detail: "Cần file cấu hình, key và lõi đạt trước." }
        : !conn.ok
          ? { title: "Model", state: "error", detail: `Không gọi được model: ${conn.error}`, fix: "Kiểm tra mạng và lõi rồi bấm Kiểm tra lại." }
          : conn.value.ok
            ? { title: "Model", state: "ok", detail: `${conn.value.model ?? "Model"} phản hồi sau ${conn.value.latency_s === null ? "?" : seconds(conn.value.latency_s)} giây` }
            : { title: "Model", state: "error", detail: conn.value.error ?? "Model không phản hồi.", fix: "Kiểm tra key, số dư tài khoản và tên model, rồi bấm Kiểm tra lại." };
  return [file, key, core, model];
}

const ICONS: Record<RowState, ReactNode> = {
  checking: <Spinner className="size-[18px] text-muted-foreground" />,
  ok: <CircleCheck className="size-[18px] text-emerald-600 dark:text-emerald-400" aria-hidden />,
  error: <CircleX className="size-[18px] text-destructive" aria-hidden />,
  waiting: <CircleDashed className="size-[18px] text-muted-foreground" aria-hidden />,
};
const STATE_LABEL: Record<RowState, string> = { checking: "đang kiểm", ok: "đạt", error: "lỗi", waiting: "chưa kiểm" };

interface Props {
  settings: Pick<Settings, "envFile" | "model" | "corePath">;
  services: OnboardingServices;
  dispatch: Dispatch<Action>;
  /** The user picks the core path (when the core row fails); the recheck runs automatically when Settings change. */
  onCorePath(path: string): void;
  onOutcome(outcome: CheckOutcome): void;
  /** The config file is the app's own model file (wording of the fixes). */
  appMode?: boolean;
}

/** Step 2: checks the config file, key and core, then test-calls the model through the core; results also update app state. */
export function StepCheck({ settings, services, dispatch, onCorePath, onOutcome, appMode = false }: Props) {
  const { envFile, model, corePath } = settings;
  const [results, setResults] = useState<Results>({});
  const run = useRef(0);
  const outcome = useRef(onOutcome);
  outcome.current = onOutcome;

  const check = useCallback(async () => {
    const id = ++run.current;
    setResults({});
    outcome.current({ ok: false, connection: null });
    const [env, core] = await Promise.all([settle(services.checkEnv(envFile, modelArg(model))), settle(services.checkCore(corePath))]);
    if (id !== run.current) return;
    if (env.ok) dispatch({ type: "env_checked", check: env.value });
    dispatch(core.ok ? { type: "core_checked", info: core.value } : { type: "core_checked", error: core.error });
    const ready = env.ok && env.value.status === "ok" && core.ok;
    setResults({ env, core, conn: ready ? undefined : "skipped" });
    if (!ready) return;
    const conn = await settle(services.checkConnection(envFile, modelArg(model), corePath));
    if (id !== run.current) return;
    setResults({ env, core, conn });
    outcome.current({ ok: conn.ok && conn.value.ok, connection: conn.ok ? conn.value : null });
  }, [services, dispatch, envFile, model, corePath]);

  useEffect(() => {
    void check();
    return () => {
      run.current++;
    };
  }, [check]);

  const rows = checkRows(results, envFile, appMode);
  const running = rows.some((r) => r.state === "checking");
  const coreMissing = results.core?.ok === false;

  const pickCore = async () => {
    const path = await services.pickFile("Chọn chương trình pdf-translate").catch(() => null);
    if (path) onCorePath(path);
  };

  return (
    <>
      <h2 className="text-lg font-semibold">Kiểm tra cấu hình và kết nối</h2>
      <p className="text-base leading-relaxed text-muted-foreground">
        Ứng dụng kiểm file cấu hình, tìm lõi dịch rồi nhờ lõi gửi một yêu cầu rất ngắn tới model bằng key trong file. Không có nội dung tài liệu nào được gửi đi ở bước này.
      </p>
      <ul className="grid rounded-lg bg-background px-4 py-1 shadow-sm" aria-label="Kết quả kiểm tra">
        {rows.map((row) => (
          <li key={row.title} data-state={row.state} aria-label={`${row.title}: ${STATE_LABEL[row.state]}`} className="flex items-start gap-3 border-t py-2.5 first:border-t-0">
            <span className="mt-0.5 shrink-0">{ICONS[row.state]}</span>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <b className="font-medium">{row.title}</b>
              <small className="text-xs break-words text-muted-foreground">{row.detail}</small>
              {row.state === "error" && row.fix && <small className="text-xs text-foreground">{row.fix}</small>}
              {row.title === "Lõi dịch" && coreMissing && (
                <span>
                  <Button type="button" variant="outline" size="sm" className="mt-1" onClick={() => void pickCore()}>
                    Chọn đường dẫn lõi…
                  </Button>
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <div>
        <Button type="button" variant="outline" disabled={running} onClick={() => void check()}>
          {running ? "Đang kiểm tra…" : "Kiểm tra lại"}
        </Button>
      </div>
    </>
  );
}

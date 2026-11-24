import { FileText, FolderOpen } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { baseName, type EnvCheck } from "../translate/client";
import { errorText, type OnboardingServices } from "./onboarding-services";

/** Tên file mẫu của repo (nằm trong git): không bao giờ chọn làm file cấu hình. */
export const TEMPLATE_NAME = ".env.example";
/** Chỗ lưu mặc định của "Tạo từ file mẫu", tính từ thư mục nhà. */
export const DEFAULT_ENV_PATH = ".config/pdf-translate/.env";

interface Props {
  envFile: string | null;
  envCheck: EnvCheck | null;
  services: OnboardingServices;
  onChoose(path: string): void;
}

type Notice = { kind: "info" | "error"; text: string };

/** Dòng phụ của file đã chọn: có key cho model nào, hoặc lý do file chưa dùng được. */
function envSummary(check: EnvCheck | null): string {
  if (!check) return "Đang kiểm file…";
  if (check.status === "ok") return `File có key cho model ${check.model}. Ứng dụng không đọc giá trị key.`;
  return check.message ?? "File cấu hình chưa dùng được.";
}

/** Bước 1: chọn file .env (chứa key và model), hoặc tạo bản sao từ file mẫu ở chỗ khác rồi mở nó để điền key. */
export function StepPickEnv({ envFile, envCheck, services, onChoose }: Props) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    try {
      const path = await services.pickFile("Chọn file cấu hình chứa key và model");
      if (!path) return;
      if (baseName(path) === TEMPLATE_NAME) {
        setNotice({ kind: "error", text: "Đây là file mẫu .env.example nằm trong git: key ghi vào đó dễ bị commit. Hãy bấm Tạo từ file mẫu để có bản sao riêng, rồi chọn bản sao đó." });
        return;
      }
      setNotice(null);
      onChoose(path);
    } catch (error) {
      setNotice({ kind: "error", text: `Không mở được hộp chọn file: ${errorText(error)}` });
    }
  };

  const fromTemplate = async () => {
    setBusy(true);
    try {
      const home = (await services.homeDir()).replace(/\/+$/, "");
      const dest = await services.saveFile("Lưu file cấu hình mới", `${home}/${DEFAULT_ENV_PATH}`);
      if (!dest) return;
      const written = await services.copyEnvTemplate(dest);
      setNotice({ kind: "info", text: `Đã tạo ${written} và mở nó trong trình soạn thảo chữ. Điền key của nhà cung cấp, lưu file, rồi bấm Chọn file .env… để chọn nó.` });
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2 className="text-lg font-semibold">Chọn file cấu hình</h2>
      <p className="text-base leading-relaxed text-muted-foreground">
        File .env chứa key của nhà cung cấp model (OpenRouter, Anthropic, Gemini…) và model dịch, dùng chung với lệnh pdf-translate trên dòng lệnh. Ứng dụng chỉ nhớ đường dẫn tới file, không lưu key.
      </p>
      {envFile ? (
        <div className="flex items-center gap-3 rounded-lg bg-background px-4 py-3 shadow-sm">
          <FileText className="size-5 shrink-0 text-primary" aria-hidden />
          <div className="grid min-w-0 flex-1">
            <code className="truncate font-mono text-sm" title={envFile}>
              {envFile}
            </code>
            <span className="text-xs text-muted-foreground">{envSummary(envCheck)}</span>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => void pick()}>
            Đổi file
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => void pick()}>
            <FolderOpen />
            Chọn file .env…
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void fromTemplate()}>
            Tạo từ file mẫu
          </Button>
        </div>
      )}
      {notice && (
        <Alert variant={notice.kind === "error" ? "destructive" : "default"}>
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      )}
    </>
  );
}

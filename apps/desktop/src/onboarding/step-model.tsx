import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ModelSettings, useModelForm, type ModelWrite } from "../dialogs/model-settings";
import type { ModelServices } from "../dialogs/use-model-catalog";
import { isAppMode, isLegacyEnvFile } from "../state/settings";
import type { AppState } from "../state/store";
import { coreMissingText } from "./step-check";

interface Props {
  state: Pick<AppState, "settings" | "modelConfig" | "core">;
  services: ModelServices;
  onWritten(write: ModelWrite): void;
  onKeyCleared(): void;
  catalogTimeoutMs?: number;
}

/**
 * Step 1: provider, model and key typed in the app, saved by "Lưu và kiểm tra" or "Lưu và lấy danh sách". The catalog comes from the core (the
 * chosen core path, if any); when the core is missing the step says so with the core check's wording.
 */
export function StepModel({ state, services, onWritten, onKeyCleared, catalogTimeoutMs }: Props) {
  const { settings, modelConfig, core } = state;
  // only a model saved in the app's own configuration is carried over, never the model of an older user's env file
  const saved = isAppMode(settings.envFile, modelConfig?.path);
  const form = useModelForm(
    { provider: saved ? settings.provider : null, model: saved ? settings.model : "", apiBase: saved ? settings.apiBase : null },
    { active: true, services, managed: modelConfig, corePath: settings.corePath, timeoutMs: catalogTimeoutMs, onWritten, onKeyCleared },
  );
  return (
    <>
      <h2 className="text-lg font-semibold">Cấu hình model</h2>
      <p className="text-base leading-relaxed text-muted-foreground">
        Chọn nhà cung cấp model, chọn hoặc gõ model dịch rồi dán key. Key được lưu trong file riêng của ứng dụng trên máy này (chỉ tài khoản của bạn đọc được) và chỉ
        được gửi tới nhà cung cấp.
      </p>
      <div className="rounded-lg bg-background px-4 py-3 shadow-sm">
        <ModelSettings
          form={form}
          legacyEnvFile={isLegacyEnvFile(settings.envFile, modelConfig?.path)}
          catalogError={(error, retry) => {
            const text =
              core.status === "missing"
                ? coreMissingText(error)
                : { detail: `Không tải được danh mục model từ lõi dịch: ${error}`, fix: "Kiểm tra lõi dịch và mạng rồi bấm Thử lại." };
            return (
              <Alert variant="destructive">
                <AlertDescription className="flex flex-col items-start gap-2">
                  <span>{text.detail}</span>
                  <span className="text-foreground">{text.fix}</span>
                  <Button type="button" variant="outline" size="sm" onClick={retry}>
                    Thử lại
                  </Button>
                </AlertDescription>
              </Alert>
            );
          }}
        />
      </div>
    </>
  );
}

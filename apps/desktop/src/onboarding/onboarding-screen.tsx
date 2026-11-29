// Welcome screen: three steps (pick the config file, check the configuration and connection, trial-translate one page). Shown
// automatically at startup when the config file, key or core is missing (`useOnboarding`); can be reopened from Settings
// ("Hướng dẫn cài đặt").
import { useCallback, useState } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress, ProgressLabel } from "@/components/ui/progress";
import type { Controller } from "../state/controller";
import { toasts } from "../state/toasts";
import type { ConnectionCheck } from "../translate/client";
import { appOnboardingServices, type OnboardingServices } from "./onboarding-services";
import { StepCheck, type CheckOutcome } from "./step-check";
import { StepPickEnv } from "./step-pick-env";
import { StepTrial } from "./step-trial";

export const STEPS = ["Chọn file cấu hình", "Kiểm tra kết nối", "Dịch thử một trang"] as const;
/** Continue button label for each step. */
export const NEXT_LABELS = ["Sang bước kiểm tra", "Sang bước dịch thử", "Vào Thư viện"] as const;

type OnboardingController = Pick<Controller, "state" | "dispatch" | "changeSettings" | "openPdf" | "cancelJob">;

interface Props {
  controller: OnboardingController;
  services?: OnboardingServices;
  /** Leave the Welcome screen (Skip, done, or open the trial-translated document). */
  onClose(): void;
}

function StepBar({ step }: { step: number }) {
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Các bước cài đặt">
      {STEPS.map((title, i) => (
        <li key={title} aria-current={i === step ? "step" : undefined}>
          <Progress value={i <= step ? 100 : 0} className={cn("flex-col-reverse gap-1.5", i < step && "[&_[data-slot=progress-indicator]]:bg-emerald-600")}>
            <ProgressLabel className={i === step ? "text-[13px] font-semibold text-foreground" : i < step ? "text-[13px] font-semibold text-emerald-700 dark:text-emerald-400" : "text-[13px] font-semibold text-muted-foreground"}>
              {i + 1}. {title}
            </ProgressLabel>
          </Progress>
        </li>
      ))}
    </ol>
  );
}

export function OnboardingScreen({ controller, services = appOnboardingServices, onClose }: Props) {
  const { state, dispatch, changeSettings } = controller;
  const [step, setStep] = useState(0);
  const [checks, setChecks] = useState<CheckOutcome>({ ok: false, connection: null });
  const [trialBusy, setTrialBusy] = useState(false);
  const connection: ConnectionCheck | null = checks.connection;

  const blocked = step === 0 ? !state.settings.envFile : step === 1 ? !checks.ok : trialBusy;
  const next = () => {
    if (step < STEPS.length - 1) return setStep(step + 1);
    onClose();
    toasts.show("Đã sẵn sàng. Kéo thả PDF vào cửa sổ hoặc bấm Mở PDF để bắt đầu dịch.");
  };
  const onOutcome = useCallback((outcome: CheckOutcome) => setChecks(outcome), []);

  return (
    <main className="h-screen overflow-y-auto bg-background" aria-label="Cài đặt lần đầu">
      <div className="mx-auto grid max-w-[640px] gap-5 px-5 py-10">
        <div className="grid justify-items-start gap-2">
          <span className="mb-2 grid size-10 place-items-center rounded-[11px] bg-primary text-sm font-bold text-primary-foreground" aria-hidden>
            VI
          </span>
          <h1 className="text-2xl leading-tight font-bold tracking-tight">Chào mừng tới PDF Translate</h1>
          <p className="max-w-[60ch] text-base leading-relaxed text-muted-foreground">
            Ba bước ngắn để dịch bài báo đầu tiên. Key của bạn nằm trong file cấu hình trên máy; ứng dụng không lưu và không gửi đi đâu khác ngoài nhà cung cấp model.
          </p>
        </div>
        <StepBar step={step} />
        <Card className="gap-4 rounded-[14px] bg-muted p-5 ring-0" aria-live="polite">
          {step === 0 && <StepPickEnv envFile={state.settings.envFile} envCheck={state.envCheck} services={services} onChoose={(envFile) => changeSettings({ envFile })} />}
          {step === 1 && <StepCheck settings={state.settings} services={services} dispatch={dispatch} onCorePath={(corePath) => changeSettings({ corePath })} onOutcome={onOutcome} />}
          {step === 2 && <StepTrial controller={controller} services={services} priceKnown={connection?.price_known ?? null} onBusy={setTrialBusy} onOpened={onClose} />}
        </Card>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Bỏ qua, cấu hình sau
          </Button>
          <span className="flex-1" />
          {step > 0 && (
            <Button type="button" variant="outline" onClick={() => setStep(step - 1)}>
              Quay lại
            </Button>
          )}
          <Button type="button" disabled={blocked} onClick={next}>
            {NEXT_LABELS[step]}
          </Button>
        </div>
      </div>
    </main>
  );
}

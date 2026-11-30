// What the Welcome screen does with the machine besides the model configuration (tests replace it with fakes). None of it reads key values:
// Rust only reports whether the file has a key, and the core checks the connection and masks keys in errors.
import { open } from "@tauri-apps/plugin-dialog";
import { countPdfChars, type CountPdf } from "../dialogs/pdf-chars";
import { checkConnection, checkEnvFile, coreInfo, probeTranslation, type ConnectionCheck, type CoreInfo, type EnvCheck, type Probe } from "../translate/client";

export interface OnboardingServices {
  /** Single-file open dialog; null when the user closes it. */
  pickFile(title: string): Promise<string | null>;
  pickPdf(): Promise<string | null>;
  checkEnv(envFile: string | null, model: string | null): Promise<EnvCheck>;
  checkCore(corePath: string | null): Promise<CoreInfo>;
  checkConnection(envFile: string | null, model: string | null, corePath: string | null): Promise<ConnectionCheck>;
  probe(pdf: string): Promise<Probe | null>;
  countPdf: CountPdf;
}

const single = (picked: string | string[] | null): string | null => (typeof picked === "string" ? picked : null);

export const appOnboardingServices: OnboardingServices = {
  pickFile: async (title) => single(await open({ multiple: false, title })),
  pickPdf: async () => single(await open({ multiple: false, title: "Chọn một PDF để dịch thử", filters: [{ name: "PDF", extensions: ["pdf"] }] })),
  checkEnv: checkEnvFile,
  checkCore: (corePath) => coreInfo(corePath),
  checkConnection,
  probe: probeTranslation,
  countPdf: countPdfChars,
};

export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

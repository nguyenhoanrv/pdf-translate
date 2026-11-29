// What the Welcome screen does with the machine (tests replace it with fakes). None of it reads key values: Rust only reports whether
// the file has a key, and the core checks the connection and masks keys in errors. "Tạo từ file mẫu" only sends the save location the
// user picked; Rust gets the repo's template file itself.
import { homeDir } from "@tauri-apps/api/path";
import { open, save } from "@tauri-apps/plugin-dialog";
import { countPdfChars, type CountPdf } from "../dialogs/pdf-chars";
import { checkConnection, checkEnvFile, copyEnvTemplate, coreInfo, probeTranslation, type ConnectionCheck, type CoreInfo, type EnvCheck, type Probe } from "../translate/client";

export interface OnboardingServices {
  /** Single-file open dialog; null when the user closes it. */
  pickFile(title: string): Promise<string | null>;
  pickPdf(): Promise<string | null>;
  /** Save dialog preset to `defaultPath`; null when the user closes it. */
  saveFile(title: string, defaultPath: string): Promise<string | null>;
  homeDir(): Promise<string>;
  copyEnvTemplate(dest: string): Promise<string>;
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
  saveFile: (title, defaultPath) => save({ title, defaultPath }),
  homeDir,
  copyEnvTemplate,
  checkEnv: checkEnvFile,
  checkCore: (corePath) => coreInfo(corePath),
  checkConnection,
  probe: probeTranslation,
  countPdf: countPdfChars,
};

export const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

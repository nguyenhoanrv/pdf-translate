// Những việc Màn chào làm với máy (test thay bằng bản giả). Không việc nào đọc giá trị key: Rust chỉ báo file có key hay không, lõi
// kiểm kết nối và che key trong lỗi. "Tạo từ file mẫu" chỉ gửi chỗ lưu người dùng chọn; Rust tự lấy file mẫu của repo.
import { homeDir } from "@tauri-apps/api/path";
import { open, save } from "@tauri-apps/plugin-dialog";
import { countPdfChars, type CountPdf } from "../dialogs/pdf-chars";
import { checkConnection, checkEnvFile, copyEnvTemplate, coreInfo, probeTranslation, type ConnectionCheck, type CoreInfo, type EnvCheck, type Probe } from "../translate/client";

export interface OnboardingServices {
  /** Hộp chọn một file; null khi người dùng đóng hộp. */
  pickFile(title: string): Promise<string | null>;
  pickPdf(): Promise<string | null>;
  /** Hộp lưu file mở sẵn ở `defaultPath`; null khi người dùng đóng hộp. */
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

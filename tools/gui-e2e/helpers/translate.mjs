import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { dropFiles } from "./app.mjs";

export const SAMPLES = process.env.TWINLEX_E2E_SAMPLES ?? "/root/samples";

/** Copy a sample PDF into the isolated HOME, drop it on the window and start translating it from the dialog. */
export async function startTranslation(sample = "text.pdf") {
  const pdf = join(process.env.E2E_HOME, sample);
  copyFileSync(join(SAMPLES, sample), pdf);
  await dropFiles([pdf]);
  const translate = await $("//button[normalize-space(.)='Dịch']");
  await translate.waitForClickable({ timeout: 30_000 });
  await translate.click();
  await $("//button[contains(., 'Bắt đầu dịch')]").click();
  return pdf;
}

/** PIDs of the translation core (`python -m twinlex.cli`) and of everything it spawned; empty when no core process is left. */
export function coreProcesses() {
  try {
    return execFileSync("pgrep", ["-f", "twinlex\\.cli"], { encoding: "utf8" }).split("\n").filter(Boolean);
  } catch {
    return []; // pgrep exits 1 when nothing matches
  }
}

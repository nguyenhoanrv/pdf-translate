import { execFileSync } from "node:child_process";
import { toLibrary } from "../helpers/app.mjs";
import { SLOW_STUB_BASE } from "../helpers/stub.mjs";
import { coreProcesses, startTranslation } from "../helpers/translate.mjs";
import { until } from "../helpers/files.mjs";

const appProcesses = () => {
  try {
    return execFileSync("pgrep", ["-f", "twinlex-e2e-launch|Twinlex.AppImage|/usr/bin/app"], { encoding: "utf8" }).split("\n").filter(Boolean);
  } catch {
    return [];
  }
};

describe("close the window while translating", () => {
  it("ends the app and the whole core process tree, nothing is left running", async () => {
    await toLibrary(SLOW_STUB_BASE);
    await startTranslation();
    await until(() => coreProcesses().length > 0, "the core never started", 60_000);

    // Closing the last window ends the WebDriver session too, so WebdriverIO reports an error that is the expected outcome here.
    await browser.closeWindow().catch(() => {});

    await until(() => coreProcesses().length === 0, `core processes still alive: ${coreProcesses().join(",")}`, 20_000);
    await until(() => appProcesses().length === 0, `app processes still alive: ${appProcesses().join(",")}`, 20_000);
  });
});

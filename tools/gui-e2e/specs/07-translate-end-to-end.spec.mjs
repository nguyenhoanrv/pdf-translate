import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { toLibrary, dropFiles } from "../helpers/app.mjs";
import { findFiles, readJson, until } from "../helpers/files.mjs";

const SAMPLES = process.env.TWINLEX_E2E_SAMPLES ?? "/root/samples";

describe("translate end to end", () => {
  it("drops a PDF, translates it with the stub model and opens the result", async () => {
    await toLibrary();
    const pdf = join(process.env.E2E_HOME, "text.pdf");
    copyFileSync(join(SAMPLES, "text.pdf"), pdf);
    await dropFiles([pdf]);

    const translate = await $("//button[normalize-space(.)='Dịch']");
    await translate.waitForClickable({ timeout: 30_000 });
    await translate.click();
    await $("//button[contains(., 'Bắt đầu dịch')]").click();

    // The core writes result.json next to the translation when it finishes; status "ok" means a complete, valid translation.
    await until(() => findFiles(process.env.E2E_HOME, "result.json").length > 0, "the core wrote no result.json");
    const result = readJson(findFiles(process.env.E2E_HOME, "result.json")[0]);
    expect(result.status).toBe("ok");

    // The reader shows both sides: the translated text carries the stub's "[VI]" mark.
    await until(() => browser.execute(() => document.body.innerText.includes("[VI]")), "the translated text never showed", 60_000);
    expect(await browser.execute(() => document.body.innerText)).toContain("Song ngữ");
  });
});

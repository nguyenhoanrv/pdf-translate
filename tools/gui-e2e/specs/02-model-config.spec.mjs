import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { configureModel } from "../helpers/configure-model.mjs";

describe("model config", () => {
  it("saves a model that talks to the stub server, in a private file, and never shows the key again", async () => {
    const result = await configureModel();
    await result.scrollIntoView();
    expect(await result.getText()).toMatch(/phản hồi sau/);

    // The key sits in a file only the user can read (0600), under the isolated XDG config directory.
    const secrets = join(process.env.E2E_HOME, ".config", "com.twinlex.pdf", "secrets");
    const files = readdirSync(secrets);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(statSync(join(secrets, f)).mode & 0o777).toBe(0o600);

    // The page itself never contains the key text again.
    expect(await browser.execute(() => document.body.innerText.includes("sk-e2e-not-a-real-key"))).toBe(false);
    expect(await $("#model-key").getValue()).toBe("");
  });
});

import { toLibrary } from "../helpers/app.mjs";

describe("keyboard shortcuts on Linux", () => {
  before(() => toLibrary());

  it("Ctrl+, opens the settings", async () => {
    await browser.keys(["Control", ","]);
    const dialog = await $("[role=dialog]");
    await dialog.waitForDisplayed({ timeout: 10_000 });
    expect(await dialog.getText()).toContain("Cài đặt");
    await browser.keys("Escape");
    await dialog.waitForDisplayed({ reverse: true, timeout: 10_000 });
  });

  it("Ctrl+/ lists the shortcuts with Ctrl, never the Mac symbols", async () => {
    await browser.keys(["Control", "/"]);
    const dialog = await $("[role=dialog]");
    await dialog.waitForDisplayed({ timeout: 10_000 });
    const text = await dialog.getText();
    expect(text).toContain("Ctrl");
    expect(text).not.toMatch(/[⌘⇧⌥]/);
  });
});

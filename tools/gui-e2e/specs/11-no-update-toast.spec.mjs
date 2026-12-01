import { toLibrary } from "../helpers/app.mjs";

describe("update check at startup", () => {
  it("shows no update toast when there is nothing to update (the silent check runs about 5 s after start)", async () => {
    await toLibrary();
    // Give the silent check time to run; a fixed wait is the only way to prove that something did NOT happen.
    await browser.pause(8_000);
    const text = await browser.execute(() => document.body.innerText);
    expect(text).not.toMatch(/bản mới|cập nhật lên/i);
  });
});

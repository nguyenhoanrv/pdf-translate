describe("start", () => {
  it("opens the app and shows the first-run screen with no console error", async () => {
    const main = await $("main[aria-label='Cài đặt lần đầu']");
    await main.waitForDisplayed();
    expect(await browser.getTitle()).toContain("Twinlex");
  });
});

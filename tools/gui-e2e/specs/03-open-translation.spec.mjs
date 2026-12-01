import { openTranslatedSample } from "../helpers/reader.mjs";

describe("open a translation", () => {
  it("draws the pages of both panes with real pixels (PDF.js canvases) and the translated text layer", async () => {
    await openTranslatedSample();
    const painted = await browser.execute(() =>
      [...document.querySelectorAll(".canvasWrapper canvas")].map((c) => {
        const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let dark = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] < 128) dark++; // text-dark pixels on the white page
        return dark;
      }),
    );
    expect(painted.length).toBeGreaterThanOrEqual(2);
    for (const dark of painted) expect(dark).toBeGreaterThan(500);

    const layers = await browser.execute(() => [...document.querySelectorAll(".textLayer")].map((t) => t.innerText));
    expect(layers.some((t) => t.includes("[VI]"))).toBe(true); // the stub marks every translated paragraph
  });
});

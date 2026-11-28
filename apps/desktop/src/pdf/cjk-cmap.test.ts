// PDF tiếng Nhật dùng font không nhúng và CMap Adobe: pdf.js chỉ ra được chữ khi có `cMapUrl`. Test này chạy pdf.js THẬT (bản legacy cho Node) với và không
// có các tùy chọn của `PDFJS_ASSETS`, để chứng minh hằng số có tác dụng chứ không phải ca nào cũng qua.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFJS_ASSETS } from "./pdfjs-assets";

const FIXTURE = new URL("./fixtures/cjk-cmap.pdf", import.meta.url);
const cmapDir = createRequire(import.meta.url).resolve("pdfjs-dist/package.json").replace("package.json", "cmaps/");

async function textOf(options: Record<string, unknown>): Promise<string> {
  const doc = await getDocument({ data: new Uint8Array(readFileSync(FIXTURE)), useWorkerFetch: false, verbosity: 0, ...options }).promise;
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  return content.items.map((i) => ("str" in i ? i.str : "")).join("");
}

describe("PDF tiếng Nhật dùng CMap Adobe", () => {
  it("đọc đúng chữ Nhật khi có cMapUrl", async () => {
    expect(await textOf({ cMapUrl: cmapDir, cMapPacked: true })).toBe("日本語のテスト");
  });
  it("không có cMapUrl thì không ra chữ Nhật (hằng số có ý nghĩa)", async () => {
    expect(await textOf({})).not.toBe("日本語のテスト");
  });
  it("hằng số chung trỏ vào thư mục dist/pdfjs và kết thúc bằng '/'", () => {
    expect(PDFJS_ASSETS.cMapPacked).toBe(true);
    for (const key of ["cMapUrl", "standardFontDataUrl", "wasmUrl", "iccUrl"] as const) {
      expect(PDFJS_ASSETS[key]).toMatch(/pdfjs\/[a-z_]+\/$/);
    }
  });
});

// Đọc chữ Nhật của các PDF mẫu bằng pdfjs-dist 6.5 của app, có và không có cMapUrl, đếm chữ CJK mỗi trang.
// Dùng: node spike/tieng-nhat/pdfjs-text-check.mjs <pdf>...
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const require = createRequire("/Users/Pionero_hoannguyen/Documents/pdf-translate/app/package.json");
const pdfjs = await import(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
const cmapDir = require.resolve("pdfjs-dist/package.json").replace("package.json", "cmaps/");
const CJK = /[぀-ヿ㐀-䶿一-鿿]/g;
const warnings = [];
const origWarn = console.log;
console.log = (...a) => (/^Warning:/.test(String(a[0])) ? warnings.push(String(a[0])) : origWarn(...a));

for (const file of process.argv.slice(2)) {
  for (const withCmap of [false, true]) {
    warnings.length = 0;
    const opts = { data: new Uint8Array(readFileSync(file)), useWorkerFetch: false, isEvalSupported: false, verbosity: 1 };
    if (withCmap) Object.assign(opts, { cMapUrl: cmapDir, cMapPacked: true });
    const doc = await pdfjs.getDocument(opts).promise;
    const perPage = [];
    let sample = "";
    for (let p = 1; p <= Math.min(doc.numPages, 6); p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const text = tc.items.map((i) => i.str).join("");
      perPage.push((text.match(CJK) || []).length);
      if (!sample && text.length > 80) sample = text.slice(40, 100);
    }
    console.log(JSON.stringify({ file: file.split("/").pop(), cMap: withCmap, pages: doc.numPages, cjkCharsFirst6Pages: perPage, warnings: [...new Set(warnings)].slice(0, 3), sample }));
  }
}

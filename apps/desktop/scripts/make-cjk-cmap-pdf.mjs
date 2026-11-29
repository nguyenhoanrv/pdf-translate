// Builds src/pdf/fixtures/cjk-cmap.pdf: a hand-written one-page PDF with a NON-embedded Japanese font (HeiseiKakuGo-W5), encoded with the
// Adobe CMap `UniJIS-UCS2-H`. pdf.js only extracts text when it finds the CMap (`cMapUrl`); this is the smallest case proving that
// `PDFJS_ASSETS` works (src/pdf/cjk-cmap.test.ts).
//
//   node apps/desktop/scripts/make-cjk-cmap-pdf.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const TEXT = "日本語のテスト";
const hex = [...TEXT].map((c) => c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")).join("");
const content = `BT /F1 24 Tf 50 700 Td <${hex}> Tj ET`;
const objects = [
  "<</Type/Catalog/Pages 2 0 R>>",
  "<</Type/Pages/Kids[3 0 R]/Count 1>>",
  "<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 800]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>",
  `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
  "<</Type/Font/Subtype/Type0/BaseFont/HeiseiKakuGo-W5/Encoding/UniJIS-UCS2-H/DescendantFonts[6 0 R]>>",
  "<</Type/Font/Subtype/CIDFontType0/BaseFont/HeiseiKakuGo-W5/CIDSystemInfo<</Registry(Adobe)/Ordering(Japan1)/Supplement 2>>/FontDescriptor 7 0 R/DW 1000>>",
  "<</Type/FontDescriptor/FontName/HeiseiKakuGo-W5/Flags 4/FontBBox[-92 -250 1010 922]/ItalicAngle 0/Ascent 752/Descent -271/CapHeight 737/StemV 87>>",
];
let pdf = "%PDF-1.4\n";
const offsets = [];
objects.forEach((body, i) => {
  offsets.push(pdf.length);
  pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
});
const xref = pdf.length;
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
pdf += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(fileURLToPath(new URL("../src/pdf/fixtures/cjk-cmap.pdf", import.meta.url)), pdf, "latin1");
console.log(`đã ghi src/pdf/fixtures/cjk-cmap.pdf (${pdf.length} byte)`);

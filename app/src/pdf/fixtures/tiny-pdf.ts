// Cho test: PDF một trang viết tay (pdf.js tự dựng lại bảng xref), có /Rotate và các dòng chữ Helvetica cỡ 20.
// Nạp bằng bản build chạy được trong Node của pdf.js để lấy viewport và text content THẬT làm chuẩn so sánh.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface TinyLine {
  x: number;
  y: number;
  text: string;
}

export function tinyPdf(rotate: number, lines: TinyLine[], size: [number, number] = [600, 800]): Uint8Array {
  const content = lines.map((l) => `BT /F1 20 Tf ${l.x} ${l.y} Td (${l.text.replace(/[()\\]/g, (c) => `\\${c}`)}) Tj ET`).join("\n");
  return new TextEncoder().encode(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${size[0]} ${size[1]}]/Rotate ${rotate}/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>endobj
4 0 obj<</Length ${content.length}>>stream
${content}
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`);
}

export async function tinyPage(rotate: number, lines: TinyLine[] = [], size?: [number, number]) {
  const doc = await getDocument({ data: tinyPdf(rotate, lines, size), useWorkerFetch: false }).promise;
  const page = await doc.getPage(1);
  return { doc, page, viewport: page.getViewport({ scale: 1 }), content: await page.getTextContent() };
}

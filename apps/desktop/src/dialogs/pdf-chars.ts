// Số chữ từng trang của một PDF chưa mở (hộp Dịch gộp của Thư viện): đọc file, mở bằng pdf.js rồi đếm bằng cùng bộ đếm với tài liệu đang
// mở (`countPage`). File quá lớn thì không đọc, như bìa của Thư viện.
import { readFile, stat } from "@tauri-apps/plugin-fs";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { MAX_COVER_BYTES } from "../library/doc-cover";
import { PDFJS_ASSETS } from "../pdf/pdfjs-assets";
import { detectPages, NO_COUNTS, type Detection, type ScriptCounts } from "../translate/source-lang";
import { COUNT_CONCURRENCY, countPageText } from "./use-book-plan";

export interface PdfChars {
  numPages: number;
  /** Số chữ của trang `i + 1`. */
  chars: number[];
  /** Ngôn ngữ nguồn đoán từ chính chữ đã đọc (cùng luật với lõi); `lang` null khi chưa đủ chữ (bản scan: lõi tự nhận khi OCR). */
  detected: Detection;
}

export type CountPdf = (pdf: string) => Promise<PdfChars>;

export const countPdfChars: CountPdf = async (pdf) => {
  const info = await stat(pdf);
  if (info.size > MAX_COVER_BYTES) throw new Error(`File lớn hơn ${Math.round(MAX_COVER_BYTES / 1024 / 1024)} MB, không đọc để ước tính.`);
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({ data: await readFile(pdf), ...PDFJS_ASSETS });
  try {
    const doc = await task.promise;
    const chars = new Array<number>(doc.numPages).fill(0);
    const scripts = new Array<ScriptCounts>(doc.numPages).fill(NO_COUNTS);
    let next = 1;
    const worker = async () => {
      while (next <= doc.numPages) {
        const page = next++;
        // trang không đọc được chữ: tính như trang ảnh
        const counted = await countPageText(doc, page).catch(() => null);
        chars[page - 1] = counted?.chars ?? 0;
        scripts[page - 1] = counted?.script ?? NO_COUNTS;
      }
    };
    await Promise.all(Array.from({ length: Math.min(COUNT_CONCURRENCY, doc.numPages) }, worker));
    return { numPages: doc.numPages, chars, detected: detectPages(chars.map((n, i) => ({ chars: n, script: scripts[i]! }))) };
  } finally {
    await task.destroy();
  }
};

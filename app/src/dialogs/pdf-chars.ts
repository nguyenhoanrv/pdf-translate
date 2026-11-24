// Số chữ từng trang của một PDF chưa mở (hộp Dịch gộp của Thư viện): đọc file, mở bằng pdf.js rồi đếm bằng cùng bộ đếm với tài liệu đang
// mở (`countPage`). File quá lớn thì không đọc, như bìa của Thư viện.
import { readFile, stat } from "@tauri-apps/plugin-fs";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { MAX_COVER_BYTES } from "../library/doc-cover";
import { COUNT_CONCURRENCY, countPage } from "./use-book-plan";

export interface PdfChars {
  numPages: number;
  /** Số chữ của trang `i + 1`. */
  chars: number[];
}

export type CountPdf = (pdf: string) => Promise<PdfChars>;

export const countPdfChars: CountPdf = async (pdf) => {
  const info = await stat(pdf);
  if (info.size > MAX_COVER_BYTES) throw new Error(`File lớn hơn ${Math.round(MAX_COVER_BYTES / 1024 / 1024)} MB, không đọc để ước tính.`);
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({ data: await readFile(pdf) });
  try {
    const doc = await task.promise;
    const chars = new Array<number>(doc.numPages).fill(0);
    let next = 1;
    const worker = async () => {
      while (next <= doc.numPages) {
        const page = next++;
        // trang không đọc được chữ: tính như trang ảnh
        chars[page - 1] = await countPage(doc, page).catch(() => 0);
      }
    };
    await Promise.all(Array.from({ length: Math.min(COUNT_CONCURRENCY, doc.numPages) }, worker));
    return { numPages: doc.numPages, chars };
  } finally {
    await task.destroy();
  }
};

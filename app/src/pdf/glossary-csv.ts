import Papa from "papaparse";

export interface GlossaryRow {
  source: string;
  target: string;
}

/** Tách CSV theo RFC 4180 (có ngoặc kép, dấu phẩy và xuống dòng trong ô); bỏ dòng mà mọi ô đều trống. */
export function parseCsv(text: string): string[][] {
  // Papa đoán một kiểu xuống dòng cho cả file; file sửa tay có thể lẫn \r\n, \n và \r, nên chuẩn hóa trước.
  return Papa.parse<string[]>(text.replace(/\r\n?/g, "\n"), { delimiter: ",", newline: "\n", skipEmptyLines: "greedy" }).data.filter((r) => r.some((v) => v.trim() !== ""));
}

/** Bảng thuật ngữ do lõi ghi: cột `source,target,tgt_lng`, dòng đầu là tiêu đề. */
export function parseGlossary(text: string): GlossaryRow[] {
  const [header, ...body] = parseCsv(text.replace(/^﻿/, ""));
  if (!header) return [];
  const source = Math.max(header.indexOf("source"), 0);
  const target = header.indexOf("target") >= 0 ? header.indexOf("target") : 1;
  return body.map((r) => ({ source: r[source] ?? "", target: r[target] ?? "" }));
}

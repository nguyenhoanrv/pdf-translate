export interface GlossaryRow {
  source: string;
  target: string;
}

/** Tách CSV theo RFC 4180 (có ngoặc kép, dấu phẩy và xuống dòng trong ô). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

/** Bảng thuật ngữ do lõi ghi: cột `source,target,tgt_lng`, dòng đầu là tiêu đề. */
export function parseGlossary(text: string): GlossaryRow[] {
  const [header, ...body] = parseCsv(text.replace(/^﻿/, ""));
  if (!header) return [];
  const source = Math.max(header.indexOf("source"), 0);
  const target = header.indexOf("target") >= 0 ? header.indexOf("target") : 1;
  return body.map((r) => ({ source: r[source] ?? "", target: r[target] ?? "" }));
}

// Hiển thị câu trả lời của LLM (Explain, Chat) dạng markdown AN TOÀN.
//
// Câu trả lời có thể mang chữ do người viết PDF cài vào (lệnh độc trong tài liệu), nên coi là dữ liệu không tin cậy:
// - không bao giờ dùng innerHTML hay dangerouslySetInnerHTML; mọi thứ thành phần tử React với chữ thường (React tự thoát ký tự);
// - HTML trong câu trả lời hiện nguyên văn thành chữ;
// - link chỉ hiện nhãn thành chữ, không có thẻ <a>, không bấm mở được;
// - ảnh không bao giờ được tải: cú pháp ảnh hiện nguyên văn thành chữ.
// Chỉ hỗ trợ phần markdown hay gặp: đoạn, tiêu đề, danh sách, trích dẫn, khối mã, mã trong dòng, đậm, nghiêng.
import type { ReactNode } from "react";

export type Inline = { t: "text"; v: string } | { t: "code"; v: string } | { t: "strong"; c: Inline[] } | { t: "em"; c: Inline[] } | { t: "br" };

export type Block =
  | { t: "p"; c: Inline[] }
  | { t: "h"; level: number; c: Inline[] }
  | { t: "ul" | "ol"; items: Inline[][] }
  | { t: "quote"; c: Inline[] }
  | { t: "pre"; v: string };

/** Tách phần trong dòng. Link `[nhãn](url)` → nhãn; ảnh `![alt](url)` → nguyên văn. */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ t: "text", v: text });
    text = "";
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\n") {
      flush();
      out.push({ t: "br" });
      i++;
      continue;
    }
    if (ch === "\\" && i + 1 < src.length && /[\\`*_[\]()!#>-]/.test(src[i + 1])) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === "`") {
      const end = src.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: "code", v: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (ch === "!" && src[i + 1] === "[") {
      const m = /^!\[[^\]\n]*\]\([^)\n]*\)/.exec(src.slice(i));
      if (m) {
        text += m[0]; // ảnh: hiện nguyên văn, không tải
        i += m[0].length;
        continue;
      }
    }
    if (ch === "[") {
      const m = /^\[([^\]\n]*)\]\(([^)\n]*)\)/.exec(src.slice(i));
      if (m) {
        flush();
        out.push(...parseInline(m[1])); // link: chỉ nhãn
        i += m[0].length;
        continue;
      }
    }
    if ((ch === "*" || ch === "_") && src[i + 1] === ch) {
      const end = src.indexOf(ch + ch, i + 2);
      if (end > i + 2) {
        flush();
        out.push({ t: "strong", c: parseInline(src.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if ((ch === "*" || ch === "_") && src[i + 1] && !/\s/.test(src[i + 1])) {
      // `_` giữa chữ (snake_case) không phải nghiêng
      const wordBefore = ch === "_" && i > 0 && /\w/.test(src[i - 1]);
      const end = src.indexOf(ch, i + 1);
      if (!wordBefore && end > i + 1 && src[end + 1] !== ch && !/\s/.test(src[end - 1])) {
        flush();
        out.push({ t: "em", c: parseInline(src.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    text += ch;
    i++;
  }
  flush();
  return out;
}

const LIST_UL = /^\s{0,3}[-*+]\s+(.*)$/;
const LIST_OL = /^\s{0,3}\d{1,3}[.)]\s+(.*)$/;

/** Tách khối. Dòng trống ngăn đoạn; dòng xuống trong một đoạn được giữ. */
export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const endPara = () => {
    if (para.length) blocks.push({ t: "p", c: parseInline(para.join("\n")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s{0,3}```/.test(line)) {
      endPara();
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s{0,3}```/.test(lines[i])) body.push(lines[i++]);
      blocks.push({ t: "pre", v: body.join("\n") }); // khối chưa đóng (đang stream) vẫn hiện
      continue;
    }
    if (!line.trim()) {
      endPara();
      continue;
    }
    const h = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      endPara();
      blocks.push({ t: "h", level: h[1].length, c: parseInline(h[2].replace(/\s#+\s*$/, "")) });
      continue;
    }
    const ul = LIST_UL.exec(line);
    const ol = ul ? null : LIST_OL.exec(line);
    if (ul || ol) {
      endPara();
      const kind = ul ? "ul" : "ol";
      const re = ul ? LIST_UL : LIST_OL;
      const items: Inline[][] = [];
      let cur = (ul ?? ol)![1];
      for (i++; i < lines.length; i++) {
        const m = re.exec(lines[i]);
        if (m) {
          items.push(parseInline(cur));
          cur = m[1];
        } else if (lines[i].trim() && /^\s{2,}/.test(lines[i])) cur += "\n" + lines[i].trim();
        else break;
      }
      items.push(parseInline(cur));
      i--;
      blocks.push({ t: kind, items });
      continue;
    }
    const q = /^\s{0,3}>\s?(.*)$/.exec(line);
    if (q) {
      endPara();
      const body = [q[1]];
      while (i + 1 < lines.length && /^\s{0,3}>/.test(lines[i + 1])) body.push(lines[++i].replace(/^\s{0,3}>\s?/, ""));
      blocks.push({ t: "quote", c: parseInline(body.join("\n")) });
      continue;
    }
    para.push(line);
  }
  endPara();
  return blocks;
}

function renderInline(nodes: Inline[]): ReactNode[] {
  return nodes.map((n, i) => {
    switch (n.t) {
      case "text":
        return n.v;
      case "code":
        return <code key={i}>{n.v}</code>;
      case "strong":
        return <strong key={i}>{renderInline(n.c)}</strong>;
      case "em":
        return <em key={i}>{renderInline(n.c)}</em>;
      case "br":
        return <br key={i} />;
    }
  });
}

/** Câu trả lời của LLM, hiển thị an toàn (xem đầu file). */
export function SafeMarkdown({ text }: { text: string }) {
  return (
    <div className="md">
      {parseMarkdown(text).map((b, i) => {
        switch (b.t) {
          case "p":
            return <p key={i}>{renderInline(b.c)}</p>;
          case "h":
            return (
              <p key={i} className={`md-h md-h${Math.min(b.level, 3)}`}>
                <strong>{renderInline(b.c)}</strong>
              </p>
            );
          case "ul":
            return (
              <ul key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>{renderInline(it)}</li>
                ))}
              </ul>
            );
          case "ol":
            return (
              <ol key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>{renderInline(it)}</li>
                ))}
              </ol>
            );
          case "quote":
            return <blockquote key={i}>{renderInline(b.c)}</blockquote>;
          case "pre":
            return <pre key={i}>{b.v}</pre>;
        }
      })}
    </div>
  );
}

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, SafeMarkdown } from "./safe-markdown";

const html = (text: string) => renderToStaticMarkup(<SafeMarkdown text={text} />);

describe("SafeMarkdown never renders model output as HTML", () => {
  it("shows raw HTML as text", () => {
    const out = html('<img src=x onerror="alert(1)"> và <script>alert(2)</script>');
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<script");
    expect(out).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(out).toContain("&lt;script&gt;alert(2)&lt;/script&gt;");
  });

  it("shows links as their label only, never as <a>", () => {
    const out = html("Xem [bấm vào đây](javascript:alert(1)) và [trang](https://evil.example)");
    expect(out).not.toContain("<a");
    expect(out).not.toContain("href");
    expect(out).not.toContain("javascript:");
    expect(out).toContain("bấm vào đây");
    expect(out).toContain("trang");
  });

  it("never loads images: the image syntax stays as text", () => {
    const out = html("![](http://tracker.example/p.png) ![logo](data:image/png;base64,AAAA)");
    expect(out).not.toContain("<img");
    expect(out).not.toContain(" src=");
    expect(out).toContain("![](http://tracker.example/p.png)");
  });

  it("does not let HTML hide inside markdown constructs", () => {
    const out = html('**<b onmouseover="x">đậm</b>** `<iframe>` > <svg onload=1>\n\n```\n<style>*{}</style>\n```');
    for (const tag of ["<b ", "<iframe", "<svg", "<style"]) expect(out).not.toContain(tag);
  });

  it("renders the supported markdown", () => {
    const out = html("# Tiêu đề\n\nĐoạn có **đậm**, *nghiêng* và `mã`.\nDòng hai.\n\n- một\n- hai\n\n1. a\n2. b\n\n> trích\n\n```\ncode\n```");
    expect(out).toContain('<p class="md-h md-h1"><strong>Tiêu đề</strong></p>');
    expect(out).toContain("<strong>đậm</strong>");
    expect(out).toContain("<em>nghiêng</em>");
    expect(out).toContain("<code>mã</code>");
    expect(out).toContain("<br/>");
    expect(out).toContain("<ul><li>một</li><li>hai</li></ul>");
    expect(out).toContain("<ol><li>a</li><li>b</li></ol>");
    expect(out).toContain("<blockquote>trích</blockquote>");
    expect(out).toContain("<pre>code</pre>");
  });

  it("keeps snake_case and lone markers as plain text", () => {
    expect(parseInline("a_b_c và 2 * 3")).toEqual([{ t: "text", v: "a_b_c và 2 * 3" }]);
    expect(parseInline("\\*không nghiêng\\*")).toEqual([{ t: "text", v: "*không nghiêng*" }]);
  });

  it("copes with half-streamed markdown", () => {
    expect(() => parseMarkdown("**chưa đóng\n```\nmã đang chạy")).not.toThrow();
    expect(parseMarkdown("```\nmã")).toEqual([{ t: "pre", v: "mã" }]);
    expect(html("[nhãn](chưa đóng")).toContain("[nhãn](chưa đóng");
  });
});

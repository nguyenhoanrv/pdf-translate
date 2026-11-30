// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SafeMarkdown } from "./safe-markdown";

afterEach(cleanup);

// react-markdown builds the tree recursively; a few KB of deeply nested text overflows the stack. The server renderer
// (renderToStaticMarkup, used in safe-markdown.test.tsx) has no error boundary, so these cases run in the DOM.
describe("SafeMarkdown với đầu vào lồng quá sâu", () => {
  it("blockquote lồng 20000 cấp: không làm sập cây React, hiện chữ gốc dạng chữ thường", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = render(<SafeMarkdown text={">".repeat(20000) + " x"} />);
    expect(view.container.textContent).toContain("x");
    expect(view.container.querySelector("blockquote")).toBeNull();
    err.mockRestore();
    // Rendering 20000 levels takes about 5 s on a CI runner, the default test timeout.
  }, 30_000);

  it("danh sách lồng 1000 cấp (chỉ vài KB chữ): dựng xong hoặc rơi về chữ thường, không bao giờ ném ra ngoài", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = render(<SafeMarkdown text={"- ".repeat(1000) + "x"} />);
    expect(view.container.textContent).toContain("x");
    err.mockRestore();
  });

  it("chữ đổi (đang stream) thì thử dựng lại: hết lỗi là markdown trở lại", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = render(<SafeMarkdown text={">".repeat(20000) + " x"} />);
    view.rerender(<SafeMarkdown text="**ổn** rồi" />);
    expect(view.container.querySelector("strong")?.textContent).toBe("ổn");
    err.mockRestore();
  }, 30_000);

  it("đầu vào bình thường vẫn dựng markdown, không qua nhánh lỗi", () => {
    const view = render(<SafeMarkdown text={"> trích\n\n- a\n- b"} />);
    expect(view.container.querySelector("blockquote")?.textContent).toContain("trích");
    expect(view.container.querySelectorAll("li")).toHaveLength(2);
  });
});

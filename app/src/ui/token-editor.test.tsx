// @vitest-environment happy-dom
import { EditorView } from "@codemirror/view";
import { act, cleanup, render, screen } from "@testing-library/react";
import { createRef, useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TokenEditor, type TokenEditorHandle, tokenLabel } from "./token-editor";

// CodeMirror đo bố cục bằng Range/ResizeObserver; happy-dom không tính bố cục nên cần các hàm đo trả hộp rỗng.
beforeAll(() => {
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) } as DOMRect;
  Range.prototype.getBoundingClientRect = () => rect;
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
});

afterEach(cleanup);

const doc = () => document.querySelector(".cm-content") as HTMLElement;
const viewOf = () => EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement)!;

function Harness({ initial, onChange, handle }: { initial: string; onChange?: (v: string) => void; handle?: React.Ref<TokenEditorHandle> }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <span id="lbl">Bản dịch</span>
      <TokenEditor
        value={value}
        labelledBy="lbl"
        ref={handle}
        onChange={(v) => {
          setValue(v);
          onChange?.(v);
        }}
      />
      <output aria-label="giá trị">{value}</output>
    </>
  );
}

describe("tokenLabel", () => {
  it("nhãn ngắn cho từng loại thẻ, thẻ lạ hiện chữ thô", () => {
    expect(tokenLabel("{v1}")).toBe("ƒ1");
    expect(tokenLabel("{12}")).toBe("ƒ12");
    expect(tokenLabel("<b>")).toBe("B");
    expect(tokenLabel("</b>")).toBe("/B");
    expect(tokenLabel("<style id='2'>")).toBe("kiểu 2");
    expect(tokenLabel("</style>")).toBe("/kiểu");
    expect(tokenLabel("[[x]]")).toBe("[[x]]");
    expect(tokenLabel("%%một chuỗi rất dài vượt giới hạn%%").endsWith("…")).toBe(true);
  });
});

describe("TokenEditor", () => {
  it("dựng được trong happy-dom: ô có vai trò textbox, tên từ aria-labelledby, thẻ thành chip, chuỗi thô vẫn là giá trị", () => {
    render(<Harness initial="Giá trị {v1} <b>đậm</b> xong" />);
    const box = screen.getByRole("textbox", { name: "Bản dịch" });
    expect(box.getAttribute("aria-multiline")).toBe("true");
    expect([...document.querySelectorAll(".cm-token")].map((c) => c.textContent)).toEqual(["ƒ1", "B", "/B"]);
    expect([...document.querySelectorAll(".cm-token")].map((c) => (c as HTMLElement).dataset.token)).toEqual(["{v1}", "<b>", "</b>"]);
    expect(viewOf().state.doc.toString()).toBe("Giá trị {v1} <b>đậm</b> xong");
  });

  it("chữ giữa <b> và </b> có lớp đậm; <b> không đóng thì không đậm", () => {
    render(<Harness initial="a <b>đậm</b> b" />);
    expect(document.querySelector(".font-bold")?.textContent).toBe("đậm");
    cleanup();
    render(<Harness initial="a <b>chưa đóng" />);
    expect(document.querySelector(".font-bold")).toBeNull();
  });

  it("gõ thì báo onChange đúng chuỗi thô; giá trị từ ngoài vào không báo ngược (không vòng lặp)", () => {
    const onChange = vi.fn();
    render(<Harness initial="Xin {v1}" onChange={onChange} />);
    act(() => viewOf().dispatch({ changes: { from: 0, to: 0, insert: "A " } }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith("A Xin {v1}");
    expect(screen.getByLabelText("giá trị").textContent).toBe("A Xin {v1}");
    expect(viewOf().state.doc.toString()).toBe("A Xin {v1}");
  });

  it("insert() chèn đúng chỗ con trỏ và đặt con trỏ sau chữ chèn", () => {
    const handle = createRef<TokenEditorHandle>();
    render(<Harness initial="ab" handle={handle} />);
    act(() => viewOf().dispatch({ selection: { anchor: 1 } }));
    act(() => handle.current!.insert("{v1}"));
    expect(viewOf().state.doc.toString()).toBe("a{v1}b");
    expect(viewOf().state.selection.main.head).toBe(5);
    expect(screen.getByLabelText("giá trị").textContent).toBe("a{v1}b");
  });

  it("chip là khối nguyên: con trỏ nhảy qua, Backspace xóa cả chip", () => {
    render(<Harness initial="a{v1}b" />);
    const v = viewOf();
    act(() => v.dispatch({ selection: { anchor: 5 } }));
    // deleteCharBackward của CodeMirror tôn trọng atomicRanges
    const ev = new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true });
    act(() => {
      doc().dispatchEvent(ev);
    });
    expect(v.state.doc.toString()).toBe("ab");
  });

  it("Cmd+Enter không bị bắt: nổi bọt lên và không chèn dòng trống", () => {
    const onKey = vi.fn();
    render(
      <div onKeyDown={onKey}>
        <Harness initial="ab" />
      </div>,
    );
    const ev = new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true, cancelable: true });
    act(() => {
      doc().dispatchEvent(ev);
    });
    expect(onKey).toHaveBeenCalled();
    expect(viewOf().state.doc.toString()).toBe("ab");
  });
});

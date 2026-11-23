// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Overlay } from "../pdf/overlay";
import type { SyncScroll } from "../pdf/sync-scroll";
import type { PdfPane } from "../pdf/viewer";
import { DispatchContext, initialState, StateContext } from "../state/store";
import type { ParagraphRecord } from "../translate/sidecar";
import { EditParagraph } from "./EditParagraph";
import { Floating } from "./floating";
import { SettingsDialog } from "./SettingsDialog";
import { ESC_OWNERS } from "./use-reading";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Khung PDF.js giả tối thiểu: đủ cho `Overlay` đăng ký bộ nghe. */
function fakePane(): PdfPane {
  const container = document.createElement("div");
  document.body.append(container);
  return { container, doc: {}, viewer: { getPageView: () => undefined, pagesCount: 0, currentPageNumber: 1 }, eventBus: { on: () => undefined } } as unknown as PdfPane;
}

/**
 * Thả chuột lên phần tử nằm trong `.pt-ui` không được coi là chọn chữ mới (nó sẽ xóa hay đổi vùng chọn của trang):
 * `Overlay` chỉ đọc vùng chọn (`readSelection`, nơi phát `onSelect`) sau một `pointerup` ngoài `.pt-ui`.
 */
async function pointerUpReadsSelection(target: Element): Promise<boolean> {
  const overlay = new Overlay({ src: fakePane(), dst: fakePane() }, { scrollPane: () => undefined } as unknown as SyncScroll);
  const spy = vi.spyOn(overlay, "readSelection");
  target.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 0 }));
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  });
  overlay.destroy();
  return spy.mock.calls.length > 0;
}

describe("lớp pt-ui của thành phần nổi và hộp thoại", () => {
  it("điều kiện đối chứng: thả chuột lên phần tử thường thì Overlay đọc vùng chọn", async () => {
    const plain = document.createElement("div");
    document.body.append(plain);
    expect(await pointerUpReadsSelection(plain)).toBe(true);
  });

  it("Floating: cả Positioner lẫn Popup đều mang pt-ui, thả chuột lên chúng không đọc vùng chọn", async () => {
    render(
      <Floating anchor={{ top: 100, bottom: 120, left: 50, right: 150 }} role="toolbar" aria-label="thử">
        <button>nút</button>
      </Floating>,
    );
    const popup = await screen.findByRole("toolbar");
    expect(popup.classList.contains("pt-ui")).toBe(true);
    const positioner = popup.parentElement!;
    expect(positioner.classList.contains("pt-ui")).toBe(true);
    expect(await pointerUpReadsSelection(positioner)).toBe(false);
    expect(await pointerUpReadsSelection(popup)).toBe(false);
  });

  it("hộp thoại: thả chuột lên nền (Backdrop) và lên nội dung không đọc vùng chọn", async () => {
    const p: ParagraphRecord = { id: "p1", page: 1, kind: "body", src_box: [0, 0, 1, 1], dst_boxes: [], src_text: "a", dst_text: "b", source_key: "k", src_raw: "a", dst_raw: "b" };
    render(<EditParagraph paragraph={p} current={null} rejected={null} locked={null} onSave={() => null} onRestore={() => undefined} onClose={() => undefined} />);
    const dialog = await screen.findByRole("dialog");
    const backdrop = document.querySelector('[data-slot="dialog-overlay"]')!;
    expect(backdrop).toBeTruthy();
    expect(await pointerUpReadsSelection(backdrop)).toBe(false);
    expect(await pointerUpReadsSelection(dialog)).toBe(false);
  });

  it("Esc khi focus nằm trong hộp thoại: bộ lọc Esc toàn cục của use-reading nhận ra role=dialog", async () => {
    render(
      <StateContext.Provider value={initialState}>
        <DispatchContext.Provider value={() => undefined}>
          <SettingsDialog open settings={initialState.settings} envCheck={null} core={initialState.core} onChange={() => undefined} onPickEnv={() => undefined} onPickCore={() => undefined} onRecheckEnv={() => undefined} onClose={() => undefined} />
        </DispatchContext.Provider>
      </StateContext.Provider>,
    );
    const dialog = await screen.findByRole("dialog", { name: "Cài đặt" });
    // Esc đến từ trong hộp thoại thì không xóa vùng chọn của trang
    expect(dialog.querySelector("button")!.closest(ESC_OWNERS)).toBe(dialog);
  });

  describe("Esc khi một thành phần nổi đang mở", () => {
    // `use-reading` nghe Esc trên window để ẩn thanh công cụ, xóa chọn và tắt làm sáng chéo. Base UI nghe trên document và
    // mặc định chặn (preventDefault + stopPropagation) nên window không bao giờ thấy phím: `Floating` phải để nó đi tiếp.
    const anchor = { top: 100, bottom: 120, left: 100, right: 160 };
    const escOnWindow = async (ui: React.ReactElement) => {
      render(ui);
      await screen.findByText("nội dung");
      const seen: boolean[] = [];
      const listener = (e: KeyboardEvent) => seen.push(e.defaultPrevented);
      window.addEventListener("keydown", listener);
      act(() => {
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      });
      window.removeEventListener("keydown", listener);
      return seen;
    };

    it("thanh công cụ (không có onOpenChange): window vẫn nhận Esc và Esc chưa bị preventDefault", async () => {
      expect(await escOnWindow(<Floating anchor={anchor}>nội dung</Floating>)).toEqual([false]);
    });

    it("thẻ chỉ đóng bằng nút ✕ (onOpenChange luôn cancel): Esc vẫn tới window", async () => {
      const onOpenChange = vi.fn((_open: boolean, _reason: string, cancel: () => void) => cancel());
      expect(await escOnWindow(<Floating anchor={anchor} onOpenChange={onOpenChange}>nội dung</Floating>)).toEqual([false]);
      expect(onOpenChange).toHaveBeenCalledWith(false, "escape-key", expect.any(Function));
    });
  });
});

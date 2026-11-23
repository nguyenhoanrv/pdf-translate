// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import fixture from "../pdf/fixtures/optimization-toc.json";
import { buildChapters } from "../pdf/chapters";
import type { OutlineNode } from "../pdf/outline";
import { fromRanges, emptySet, type PageSet } from "../pdf/page-set";
import type { Settings } from "../state/store";
import type { EnvCheck, Segment } from "../translate/client";
import { TranslateOptions } from "./TranslateOptions";
import type { BookView } from "./use-book-plan";

beforeAll(() => {
  // happy-dom chưa có showModal/close cho <dialog>
  HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});
afterEach(cleanup);

const chapters = buildChapters(fixture.outline as OutlineNode[], fixture.numPages);
const env: EnvCheck = { status: "ok", message: null, model: "openai/stub", fileModel: null, reviewModel: null, glossaryModel: null, customApiBase: true, missing: [], unverified: [] };
const settings: Settings = { envFile: "/x/stub.settings", model: "", corePath: null, pages: "", noReview: false, ignoreCache: false };
const seg = (pages: string): Segment => ({ pages, model: "openai/stub", finished_at: "x", translate_s: 400, setup_s: 20, glossary_usd: 0.02, translate_usd: 0.4 });

function makeBook(over: Partial<BookView> = {}): BookView {
  return { numPages: 634, chapters, translated: emptySet, queued: emptySet, segments: [], chars: () => 2000, request: vi.fn(), version: 0, ...over };
}

function setup(over: { book?: Partial<BookView>; settings?: Partial<Settings>; hasTranslation?: boolean; preselectPage?: number | null } = {}) {
  const onStart = vi.fn();
  const onAppend = vi.fn();
  const onChange = vi.fn();
  const utils = render(
    <TranslateOptions
      open
      settings={{ ...settings, ...over.settings }}
      envCheck={env}
      hasTranslation={over.hasTranslation ?? false}
      book={makeBook(over.book)}
      preselectPage={over.preselectPage ?? null}
      onChange={onChange}
      onOpenSettings={vi.fn()}
      onStart={onStart}
      onAppend={onAppend}
      onClose={vi.fn()}
    />,
  );
  return { onStart, onAppend, onChange, ...utils };
}

const checkbox = (name: string) => within(screen.getByRole("list", { name: "Chương của tài liệu" })).getByRole("checkbox", { name: new RegExp(`^${name}`) });
const primary = () => document.querySelector("button.primary") as HTMLButtonElement;

describe("hộp Dịch: chọn chương", () => {
  it("chưa chọn gì và chưa có bản dịch: nút dịch cả tài liệu, ước tính cho cả cuốn", () => {
    const { onStart } = setup();
    expect(primary().textContent).toBe("Dịch cả tài liệu");
    expect(screen.getByRole("status").textContent).toContain("634 trang");
    fireEvent.click(primary());
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("chọn hai chương thì nút ghi số trang và gọi onAppend với spec hợp", () => {
    const { onAppend } = setup();
    fireEvent.click(checkbox("Introduction"));
    fireEvent.click(checkbox("Derivatives and Gradients"));
    expect(primary().textContent).toBe("Dịch 42 trang");
    expect(screen.getByRole("status").textContent).toMatch(/^42 trang · khoảng [\d,]+ USD · khoảng \d+ phút/);
    fireEvent.click(primary());
    expect(onAppend).toHaveBeenCalledWith("21-62");
  });

  it("chương đã dịch hết bị khóa; chương dịch một phần chỉ dịch phần còn lại", () => {
    const translated: PageSet = fromRanges([[21, 42], [43, 50]]);
    const { onAppend } = setup({ hasTranslation: true, book: { translated, segments: [seg("21-42"), seg("43-50")] } });
    expect((checkbox("Introduction") as HTMLInputElement).disabled).toBe(true);
    expect((checkbox("Derivatives and Gradients") as HTMLInputElement).disabled).toBe(false);
    expect(screen.getAllByText("đã dịch").length).toBeGreaterThan(0);
    expect(screen.getAllByText("dịch một phần").length).toBeGreaterThan(0);
    fireEvent.click(checkbox("Derivatives and Gradients"));
    expect(primary().textContent).toBe("Dịch 12 trang");
    fireEvent.click(primary());
    expect(onAppend).toHaveBeenCalledWith("51-62");
  });

  it("ô gõ tay hợp với chương đã chọn", () => {
    const { onAppend } = setup({ settings: { pages: "100-101,43" } });
    fireEvent.click(checkbox("Derivatives and Gradients"));
    expect(primary().textContent).toBe("Dịch 22 trang");
    fireEvent.click(primary());
    expect(onAppend).toHaveBeenCalledWith("43-62,100-101");
  });

  it("đã có bản dịch mà không chọn gì thì khóa nút; chọn chương đã dịch rồi thì N bằng 0", () => {
    const { onAppend } = setup({ hasTranslation: true, book: { translated: fromRanges([[21, 42]]), segments: [seg("21-42")] } });
    expect(primary().disabled).toBe(true);
    expect(primary().textContent).toBe("Dịch 0 trang");
    expect(screen.getByRole("status").textContent).toContain("Chọn chương");
    fireEvent.submit(primary().closest("form")!);
    expect(onAppend).not.toHaveBeenCalled();
  });

  it("trang đã có trong hàng đợi không tính vào N", () => {
    setup({ book: { queued: fromRanges([[43, 50]]) } });
    fireEvent.click(checkbox("Derivatives and Gradients"));
    expect(primary().textContent).toBe("Dịch 12 trang");
  });

  it("không có mục lục thì chỉ có ô trang; dải gõ tay sai thì khóa nút và báo", () => {
    setup({ book: { chapters: [] }, settings: { pages: "5-9" } });
    expect(screen.queryByRole("list", { name: "Chương của tài liệu" })).toBeNull();
    expect(primary().textContent).toBe("Dịch 5 trang");
    cleanup();
    setup({ book: { chapters: [] }, settings: { pages: "x-y" } });
    expect(primary().disabled).toBe(true);
    expect(screen.getByText(/chưa đúng/)).toBeTruthy();
  });

  it("đang đếm chữ thì hiện đang ước tính", () => {
    setup({ book: { chars: () => null } });
    fireEvent.click(checkbox("Introduction"));
    expect(screen.getByRole("status").textContent).toBe("đang ước tính…");
  });

  it("đã có phần cùng model: ước tính theo hệ số của phần đó", () => {
    setup({ hasTranslation: true, book: { translated: fromRanges([[21, 42]]), segments: [seg("21-42")], chars: () => 1000 } });
    fireEvent.click(checkbox("Derivatives and Gradients"));
    // 22 trang đã dịch × 1000 chữ = 22 000 chữ tốn 0,4 + 0,02 USD, 420 giây; 20 trang mới = 20 000 chữ
    expect(screen.getByRole("status").textContent).toBe("20 trang · khoảng 0,38 USD · khoảng 6 phút");
  });

  it("mở từ băng chưa dịch: chương chứa trang được chọn sẵn; không có mục lục thì điền ô trang", () => {
    const { onChange } = setup({ preselectPage: 50 });
    expect((checkbox("Derivatives and Gradients") as HTMLInputElement).checked).toBe(true);
    expect(primary().textContent).toBe("Dịch 20 trang");
    expect(onChange).not.toHaveBeenCalled();
    cleanup();
    const second = setup({ book: { chapters: [] }, preselectPage: 7 });
    expect(second.onChange).toHaveBeenCalledWith({ pages: "7" });
  });

  it("dịch lại các trang đã dịch nằm trong mục riêng với nút Dịch lại cả bản", () => {
    const { onStart } = setup({ hasTranslation: true, book: { translated: fromRanges([[21, 62]]), segments: [seg("21-42"), seg("43-62")] } });
    fireEvent.click(screen.getByText("Dịch lại các trang đã dịch"));
    fireEvent.click(screen.getByRole("button", { name: "Dịch lại cả bản" }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });
});

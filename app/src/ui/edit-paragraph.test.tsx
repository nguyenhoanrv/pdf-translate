// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ParagraphMap } from "../pdf/parmap";
import { REASON_TOKENS, sameSourceCount } from "../state/edits";
import type { ParagraphRecord } from "../translate/sidecar";
import { ChangesBar, describePending, RejectedBanner } from "./ChangesBar";
import { EditParagraph, explainProblem } from "./EditParagraph";
import { editorText, moveCursor, stubRangeLayout, typeInEditor } from "./token-editor-test-utils";

beforeAll(stubRangeLayout);
afterEach(cleanup);

const p: ParagraphRecord = {
  id: "p2-04-abcdef",
  page: 2,
  kind: "body",
  src_box: [0.1, 0.1, 0.9, 0.2],
  dst_boxes: [[0.1, 0.1, 0.9, 0.2]],
  src_text: "The value • is 3.5 here",
  dst_text: "Giá trị • là 3,5 đây",
  source_key: "k1",
  src_raw: "The value {v1} is 3.5 <style id='2'>here</style>",
  dst_raw: "Giá trị {v1} là 3,5 <style id='2'>đây</style>",
};

function open(over: Partial<Parameters<typeof EditParagraph>[0]> = {}) {
  const props = { paragraph: p, current: null, rejected: null, locked: null, onSave: vi.fn(() => null), onRestore: vi.fn(), onClose: vi.fn(), ...over };
  render(<EditParagraph {...props} />);
  const save = screen.getByRole("button", { name: "Lưu" }) as HTMLButtonElement;
  return { props, save };
}

describe("EditParagraph", () => {
  it("chữ gốc chỉ đọc (src_text), ô sửa bắt đầu từ bản dịch thô dst_raw, placeholder hiện thành ô riêng", () => {
    const { save } = open();
    expect(screen.getByLabelText("Chữ gốc (chỉ đọc)").textContent).toBe(p.src_text);
    expect(screen.getByLabelText("Chữ gốc (chỉ đọc)").tagName).not.toBe("TEXTAREA");
    expect(editorText()).toBe(p.dst_raw);
    expect(save.disabled).toBe(true); // chưa đổi gì
    // thẻ hiện thành chip ngay trong ô sửa (không còn khối xem trước riêng); chuỗi thô vẫn là giá trị
    expect(screen.getByRole("textbox", { name: "Bản dịch (thô)" })).toBeTruthy();
    expect([...document.querySelectorAll(".cm-token")].map((c) => (c as HTMLElement).dataset.token)).toEqual(["{v1}", "<style id='2'>", "</style>"]);
    expect(screen.queryByLabelText("Xem trước")).toBeNull();
    expect(screen.getByLabelText("Placeholder và thẻ phải giữ").querySelectorAll("code")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Khôi phục bản máy dịch" })).toBeNull();
  });

  it("sửa hợp lệ thì Lưu, đổi dấu thập phân cũng được", async () => {
    const { save, props } = open();
    typeInEditor("Giá trị {v1} bằng 3.5 <style id='2'>ở đây</style>");
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(props.onSave).toHaveBeenCalledWith("Giá trị {v1} bằng 3.5 <style id='2'>ở đây</style>"));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("xóa placeholder: cảnh báo nêu rõ cái thiếu, không cho lưu, bấm ô thiếu để chèn lại", () => {
    const { save, props } = open();
    typeInEditor("Giá trị là 3,5 <style id='2'>đây</style>");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("{v1}");
    expect(alert.textContent).toContain("chưa lưu được");
    expect(save.disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter", metaKey: true });
    expect(props.onSave).not.toHaveBeenCalled();
    moveCursor(0);
    fireEvent.click(screen.getByRole("button", { name: "{v1} +" }));
    expect(editorText()).toBe("{v1}Giá trị là 3,5 <style id='2'>đây</style>");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(save.disabled).toBe(false);
  });

  it("đổi chữ số, thêm placeholder lạ, hay để trống: không cho lưu, có lý do", () => {
    const { save } = open();
    typeInEditor("Giá trị {v1} là 4 <style id='2'>đây</style>");
    expect(screen.getByRole("alert").textContent).toContain("chữ số");
    expect(save.disabled).toBe(true);
    typeInEditor("Giá trị {v1} {v9} là 3,5 <style id='2'>đây</style>");
    expect(screen.getByRole("alert").textContent).toContain("{v9}");
    typeInEditor("   ");
    expect(screen.getByRole("alert").textContent).toContain("không được để trống");
    expect(save.disabled).toBe(true);
  });

  it("đoạn đã sửa: mở bằng bản sửa, có Khôi phục bản máy dịch; lý do bị lõi từ chối hiện ra", () => {
    const current = { id: p.id, source_key: "k1", src_text: p.src_text, translation: "Bản sửa {v1} 3,5 <style id='2'>x</style>" };
    const { props } = open({ current, rejected: REASON_TOKENS });
    expect(editorText()).toBe(current.translation);
    expect(screen.getByText("Đã sửa tay")).toBeTruthy();
    expect(screen.getAllByRole("alert")[0].textContent).toContain(REASON_TOKENS);
    fireEvent.click(screen.getByRole("button", { name: "Khôi phục bản máy dịch" }));
    expect(props.onRestore).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it("đang dựng lại: khóa Lưu và Khôi phục, nêu lý do", () => {
    const current = { id: p.id, source_key: "k1", src_text: "", translation: "Bản sửa {v1} 3,5 <style id='2'>x</style>" };
    const { save } = open({ current, locked: "Lõi đang dựng lại" });
    typeInEditor("Khác {v1} 3,5 <style id='2'>x</style>");
    expect(save.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Khôi phục bản máy dịch" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Lõi đang dựng lại")).toBeTruthy();
  });

  it("đoạn của bản đồ cũ (không có source_key) không lưu được", () => {
    const { save } = open({ paragraph: { ...p, source_key: "" } });
    typeInEditor("Giá trị {v1} bằng 3,5 <style id='2'>đây</style>");
    expect(save.disabled).toBe(true);
    expect(screen.getByText(/chưa có khóa nối/)).toBeTruthy();
  });

  it("Lưu bị store từ chối thì giữ hộp thoại và báo lỗi; Esc và Hủy đóng mà không lưu; Cmd+Enter lưu", async () => {
    const { save, props } = open({ onSave: vi.fn(() => "Không lưu được bản sửa.") });
    typeInEditor("Giá trị {v1} bằng 3,5 <style id='2'>đây</style>");
    fireEvent.click(save);
    expect((await screen.findByRole("alert")).textContent).toContain("Không lưu được");
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(props.onClose).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter", metaKey: true });
    await waitFor(() => expect(props.onSave).toHaveBeenCalledTimes(2));
  });

  it("có onRebuild: Lưu và dựng lại lưu, đóng rồi dựng lại; Chỉ lưu không dựng lại; Cmd+Enter là Lưu và dựng lại", async () => {
    const onRebuild = vi.fn();
    const props = { paragraph: p, current: null, rejected: null, locked: null, onSave: vi.fn(() => null), onRestore: vi.fn(), onClose: vi.fn(), onRebuild };
    const valid = "Giá trị {v1} bằng 3,5 <style id='2'>đây</style>";
    render(<EditParagraph {...props} />);
    expect(screen.queryByRole("button", { name: "Lưu" })).toBeNull();
    const both = screen.getByRole("button", { name: "Lưu và dựng lại" }) as HTMLButtonElement;
    expect(both.disabled).toBe(true);
    typeInEditor(valid);
    fireEvent.click(screen.getByRole("button", { name: "Chỉ lưu" }));
    await waitFor(() => expect(props.onSave).toHaveBeenCalledWith(valid));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(onRebuild).not.toHaveBeenCalled();
    fireEvent.click(both);
    await waitFor(() => expect(onRebuild).toHaveBeenCalledTimes(1));
    expect(props.onSave).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter", metaKey: true });
    await waitFor(() => expect(onRebuild).toHaveBeenCalledTimes(2));
  });

  it("Lưu và dựng lại: lưu hỏng thì không dựng lại và giữ hộp thoại", async () => {
    const onRebuild = vi.fn();
    const onClose = vi.fn();
    render(<EditParagraph paragraph={p} current={null} rejected={null} locked={null} onSave={() => "Không lưu được bản sửa."} onRestore={vi.fn()} onClose={onClose} onRebuild={onRebuild} />);
    typeInEditor("Giá trị {v1} bằng 3,5 <style id='2'>đây</style>");
    fireEvent.click(screen.getByRole("button", { name: "Lưu và dựng lại" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Không lưu được");
    expect(onRebuild).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("còn đoạn khác cùng chữ nguồn: cảnh báo chúng sẽ đổi theo; không có thì không cảnh báo", () => {
    const twin = { ...p, id: "p9-01-abcdef", page: 9 };
    const other = { ...p, id: "p3-01-ffffff", source_key: "k2" };
    const map = new ParagraphMap({ version: 1, source_pdf: "a.pdf", run_started_at: "t", paragraphs: [p, twin, other, { ...twin, id: "p12-01-abcdef" }] });
    expect(sameSourceCount(map, p)).toBe(2);
    expect(sameSourceCount(map, other)).toBe(0);
    expect(sameSourceCount(null, p)).toBe(0);
    expect(sameSourceCount(map, { ...p, source_key: "" })).toBe(0);
    open({ sameSource: 2 });
    expect(screen.getByRole("note").textContent).toBe("Có 2 đoạn khác cùng chữ nguồn sẽ đổi theo.");
    cleanup();
    open({ sameSource: 0 });
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("đoạn không có placeholder: không có danh sách giữ nguyên", () => {
    open({ paragraph: { ...p, src_raw: "Plain text", dst_raw: "Chữ thường" } });
    expect(screen.queryByLabelText("Placeholder và thẻ phải giữ")).toBeNull();
  });

  describe("ô sửa dạng chip: các tình huống biên", () => {
    const content = () => document.querySelector(".cm-content") as HTMLElement;
    const tokens = () => [...document.querySelectorAll(".cm-token")].map((c) => (c as HTMLElement).dataset.token);

    it("mở ra thì focus nằm trong ô sửa; bấm nhãn cũng đưa focus vào ô", () => {
      open();
      expect(content().contains(document.activeElement)).toBe(true);
      (document.activeElement as HTMLElement).blur();
      fireEvent.click(screen.getByText("Bản dịch (thô)"));
      expect(content().contains(document.activeElement)).toBe(true);
    });

    it("Backspace ngay sau chip xóa cả chip: báo thiếu, bấm nút chèn lại đúng chỗ con trỏ thì hết lỗi và có thể lưu", () => {
      const { save } = open();
      moveCursor(editorText().indexOf("{v1}") + 4);
      fireEvent.keyDown(content(), { key: "Backspace" });
      expect(editorText()).toBe("Giá trị  là 3,5 <style id='2'>đây</style>");
      expect(tokens()).toEqual(["<style id='2'>", "</style>"]);
      expect(screen.getByRole("alert").textContent).toContain("{v1}");
      expect(save.disabled).toBe(true);
      moveCursor(editorText().indexOf("  là") + 1);
      fireEvent.click(screen.getByRole("button", { name: "{v1} +" }));
      expect(editorText()).toBe(p.dst_raw);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(tokens()).toEqual(["{v1}", "<style id='2'>", "</style>"]);
    });

    it("gõ thêm một thẻ lạ (kể cả `<i>`) thì báo có thêm, không cho lưu", () => {
      const { save } = open();
      typeInEditor("Giá trị {v1} là 3,5 <i><style id='2'>đây</style>");
      const alert = screen.getByRole("alert").textContent ?? "";
      expect(alert).toContain("có thêm <i>");
      expect(save.disabled).toBe(true);
    });

    it("chèn chữ có thẻ vào giữa câu: chip cập nhật và giá trị gửi đi là chuỗi thô", async () => {
      const { props } = open({ paragraph: { ...p, src_raw: "A {v1} B {v2} C", dst_raw: "A {v1} B C" } });
      expect(tokens()).toEqual(["{v1}"]);
      typeInEditor("A {v1} B {v2} C");
      expect(tokens()).toEqual(["{v1}", "{v2}"]);
      fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
      await waitFor(() => expect(props.onSave).toHaveBeenCalledWith("A {v1} B {v2} C"));
    });

    it("Esc và Cmd+Enter gõ trong ô nổi bọt lên hộp thoại: đóng, và lưu mà không thêm dòng trống", async () => {
      const { props } = open();
      typeInEditor("Giá trị {v1} bằng 3,5 <style id='2'>đây</style>");
      fireEvent.keyDown(content(), { key: "Enter", metaKey: true });
      await waitFor(() => expect(props.onSave).toHaveBeenCalledWith("Giá trị {v1} bằng 3,5 <style id='2'>đây</style>"));
      expect(editorText()).not.toContain("\n");
      fireEvent.keyDown(content(), { key: "Escape" });
      await waitFor(() => expect(props.onClose).toHaveBeenCalled());
    });

    it("đoạn có thẻ kéo qua nhiều dòng (`<` … `>`): mở được, sửa và lưu được", async () => {
      const raw = "x < 3\nvà y > 2 {v1}";
      const { props } = open({ paragraph: { ...p, src_raw: raw, dst_raw: raw } });
      expect(tokens()).toEqual(["< 3\nvà y >", "{v1}"]);
      expect(editorText()).toBe(raw);
      typeInEditor("X < 3\nvà y > 2 {v1}");
      fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
      await waitFor(() => expect(props.onSave).toHaveBeenCalledWith("X < 3\nvà y > 2 {v1}"));
    });

    it("gõ `<` giữa câu rồi `>` ở sau: chữ gõ tay hiện nguyên văn (không bị chip nuốt), báo thiếu và thừa thẻ để sửa được", () => {
      const raw = "A <b>x</b>";
      open({ paragraph: { ...p, src_raw: raw, dst_raw: raw } });
      typeInEditor("nếu a < b thì <b>x</b>");
      expect(tokens()).toEqual(["</b>"]);
      expect(content().textContent).toContain("nếu a < b thì <b>x");
      expect(screen.getByRole("alert").textContent).toContain("thiếu <b>");
    });

    it("bản dịch có xuống dòng kiểu Windows: mở ra vẫn là chưa đổi (nút Lưu khóa), gõ rồi trả về như cũ cũng là chưa đổi", () => {
      const raw = "Giá trị {v1} là 3,5\r\n<style id='2'>đây</style>";
      const { save } = open({ paragraph: { ...p, dst_raw: raw } });
      expect(save.disabled).toBe(true);
      typeInEditor("Giá trị {v1} là 3,5\n<style id='2'>đây!</style>");
      expect(save.disabled).toBe(false);
      typeInEditor("Giá trị {v1} là 3,5\n<style id='2'>đây</style>");
      expect(save.disabled).toBe(true);
    });

    it("đoạn chỉ có `<b>` và không có placeholder: danh sách giữ nguyên có đủ cặp thẻ, xóa một thẻ thì có nút chèn lại", () => {
      open({ paragraph: { ...p, src_raw: "<b>Chưa hiểu đủ:</b> có ngữ cảnh", dst_raw: "<b>Chưa hiểu đủ:</b> có ngữ cảnh" } });
      expect(screen.getByLabelText("Placeholder và thẻ phải giữ").querySelectorAll("code")).toHaveLength(2);
      typeInEditor("Chưa hiểu đủ:</b> có ngữ cảnh");
      expect(screen.getByRole("button", { name: "<b> +" })).toBeTruthy();
    });
  });

  it("giải thích lý do bằng lời người đọc", () => {
    expect(explainProblem(REASON_TOKENS, ["{v1}"], ["{v2}"])).toContain("đang thiếu {v1}; có thêm {v2}");
    expect(explainProblem("lý do lạ", [], [])).toBe("lý do lạ");
  });
});

describe("ChangesBar", () => {
  const pending = (edited: number, restored: number, terms: number) => ({
    edited: Array.from({ length: edited }, (_, i) => `e${i}`),
    restored: Array.from({ length: restored }, (_, i) => `r${i}`),
    terms: Array.from({ length: terms }, (_, i) => `t${i}`),
    total: edited + restored + terms,
  });

  it("không có thay đổi: ẩn; có thì hiện số và nút Dựng lại", () => {
    const onRebuild = vi.fn();
    const { container, rerender } = render(<ChangesBar pending={pending(0, 0, 0)} running={false} queued={false} onRebuild={onRebuild} />);
    expect(container.textContent).toBe("");
    rerender(<ChangesBar pending={pending(2, 1, 1)} running={false} queued={false} onRebuild={onRebuild} />);
    expect(screen.getByRole("status").textContent).toContain("Có 4 thay đổi chưa dựng lại");
    expect(screen.getByRole("status").textContent).toContain("2 đoạn sửa tay, 1 đoạn khôi phục bản máy dịch, 1 thuật ngữ");
    fireEvent.click(screen.getByRole("button", { name: "Dựng lại" }));
    expect(onRebuild).toHaveBeenCalled();
  });

  it("đang dựng lại (thanh tiến độ hiện): ẩn; đã xếp hàng: báo và khóa nút", () => {
    const { container, rerender } = render(<ChangesBar pending={pending(1, 0, 0)} running={true} queued={false} onRebuild={vi.fn()} />);
    expect(container.textContent).toBe("");
    rerender(<ChangesBar pending={pending(1, 0, 0)} running={false} queued={true} onRebuild={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toContain("Đã xếp dựng lại");
    expect((screen.getByRole("button", { name: "Dựng lại" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("mô tả gọn", () => {
    expect(describePending(pending(0, 0, 3))).toBe("3 thuật ngữ");
  });
});

describe("RejectedBanner", () => {
  const map = new ParagraphMap({ version: 1, source_pdf: "a.pdf", run_started_at: "t", paragraphs: [p] });

  it("liệt kê đoạn bị từ chối kèm lý do, Xem và Sửa đúng đoạn, đóng được", () => {
    const onShow = vi.fn();
    const onEdit = vi.fn();
    const rejected = new Map([[p.id, REASON_TOKENS], ["p9-mat", "số khác chữ nguồn"]]);
    const { container } = render(<RejectedBanner rejected={rejected} map={map} onShow={onShow} onEdit={onEdit} />);
    expect(screen.getByRole("alert").textContent).toContain("2 bản sửa bị lõi từ chối");
    expect(container.textContent).toContain(`Trang 2: ${REASON_TOKENS}`);
    expect(container.textContent).toContain("Đoạn p9-mat: số khác chữ nguồn");
    fireEvent.click(screen.getByRole("button", { name: "Xem" }));
    fireEvent.click(screen.getByRole("button", { name: "Sửa" }));
    expect(onShow).toHaveBeenCalledWith(p.id);
    expect(onEdit).toHaveBeenCalledWith(p.id);
    fireEvent.click(screen.getByRole("button", { name: "Đóng thông báo" }));
    expect(container.textContent).toBe("");
  });

  it("không có gì bị từ chối: không hiện", () => {
    const { container } = render(<RejectedBanner rejected={new Map()} map={map} onShow={vi.fn()} onEdit={vi.fn()} />);
    expect(container.textContent).toBe("");
  });
});

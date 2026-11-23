// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ParagraphMap } from "../pdf/parmap";
import { REASON_TOKENS, sameSourceCount } from "../state/edits";
import type { ParagraphRecord } from "../translate/sidecar";
import { ChangesBar, describePending, RejectedBanner } from "./ChangesBar";
import { EditParagraph, explainProblem } from "./EditParagraph";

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
  const area = screen.getByLabelText("Bản dịch (thô)") as HTMLTextAreaElement;
  const save = screen.getByRole("button", { name: "Lưu" }) as HTMLButtonElement;
  return { props, area, save };
}

describe("EditParagraph", () => {
  it("chữ gốc chỉ đọc (src_text), ô sửa bắt đầu từ bản dịch thô dst_raw, placeholder hiện thành ô riêng", () => {
    const { area, save } = open();
    expect(screen.getByLabelText("Chữ gốc (chỉ đọc)").textContent).toBe(p.src_text);
    expect(screen.getByLabelText("Chữ gốc (chỉ đọc)").tagName).not.toBe("TEXTAREA");
    expect(area.value).toBe(p.dst_raw);
    expect(save.disabled).toBe(true); // chưa đổi gì
    const preview = screen.getByLabelText("Xem trước");
    expect([...preview.querySelectorAll("code")].map((c) => c.textContent)).toEqual(["{v1}", "<style id='2'>", "</style>"]);
    expect(screen.getByLabelText("Placeholder và thẻ phải giữ").querySelectorAll("code")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Khôi phục bản máy dịch" })).toBeNull();
  });

  it("sửa hợp lệ thì Lưu, đổi dấu thập phân cũng được", async () => {
    const { area, save, props } = open();
    fireEvent.change(area, { target: { value: "Giá trị {v1} bằng 3.5 <style id='2'>ở đây</style>" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(props.onSave).toHaveBeenCalledWith("Giá trị {v1} bằng 3.5 <style id='2'>ở đây</style>"));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("xóa placeholder: cảnh báo nêu rõ cái thiếu, không cho lưu, bấm ô thiếu để chèn lại", () => {
    const { area, save, props } = open();
    fireEvent.change(area, { target: { value: "Giá trị là 3,5 <style id='2'>đây</style>" } });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("{v1}");
    expect(alert.textContent).toContain("chưa lưu được");
    expect(save.disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter", metaKey: true });
    expect(props.onSave).not.toHaveBeenCalled();
    area.setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "{v1} +" }));
    expect(area.value).toBe("{v1}Giá trị là 3,5 <style id='2'>đây</style>");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(save.disabled).toBe(false);
  });

  it("đổi chữ số, thêm placeholder lạ, hay để trống: không cho lưu, có lý do", () => {
    const { area, save } = open();
    fireEvent.change(area, { target: { value: "Giá trị {v1} là 4 <style id='2'>đây</style>" } });
    expect(screen.getByRole("alert").textContent).toContain("chữ số");
    expect(save.disabled).toBe(true);
    fireEvent.change(area, { target: { value: "Giá trị {v1} {v9} là 3,5 <style id='2'>đây</style>" } });
    expect(screen.getByRole("alert").textContent).toContain("{v9}");
    fireEvent.change(area, { target: { value: "   " } });
    expect(screen.getByRole("alert").textContent).toContain("không được để trống");
    expect(save.disabled).toBe(true);
  });

  it("đoạn đã sửa: mở bằng bản sửa, có Khôi phục bản máy dịch; lý do bị lõi từ chối hiện ra", () => {
    const current = { id: p.id, source_key: "k1", src_text: p.src_text, translation: "Bản sửa {v1} 3,5 <style id='2'>x</style>" };
    const { area, props } = open({ current, rejected: REASON_TOKENS });
    expect(area.value).toBe(current.translation);
    expect(screen.getByText("Đã sửa tay")).toBeTruthy();
    expect(screen.getAllByRole("alert")[0].textContent).toContain(REASON_TOKENS);
    fireEvent.click(screen.getByRole("button", { name: "Khôi phục bản máy dịch" }));
    expect(props.onRestore).toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalled();
  });

  it("đang dựng lại: khóa Lưu và Khôi phục, nêu lý do", () => {
    const current = { id: p.id, source_key: "k1", src_text: "", translation: "Bản sửa {v1} 3,5 <style id='2'>x</style>" };
    const { area, save } = open({ current, locked: "Lõi đang dựng lại" });
    fireEvent.change(area, { target: { value: "Khác {v1} 3,5 <style id='2'>x</style>" } });
    expect(save.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Khôi phục bản máy dịch" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Lõi đang dựng lại")).toBeTruthy();
  });

  it("đoạn của bản đồ cũ (không có source_key) không lưu được", () => {
    const { area, save } = open({ paragraph: { ...p, source_key: "" } });
    fireEvent.change(area, { target: { value: "Giá trị {v1} bằng 3,5 <style id='2'>đây</style>" } });
    expect(save.disabled).toBe(true);
    expect(screen.getByText(/chưa có khóa nối/)).toBeTruthy();
  });

  it("Lưu bị store từ chối thì giữ hộp thoại và báo lỗi; Esc và Hủy đóng mà không lưu; Cmd+Enter lưu", async () => {
    const { area, save, props } = open({ onSave: vi.fn(() => "Không lưu được bản sửa.") });
    fireEvent.change(area, { target: { value: "Giá trị {v1} bằng 3,5 <style id='2'>đây</style>" } });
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
    const area = screen.getByLabelText("Bản dịch (thô)");
    const both = screen.getByRole("button", { name: "Lưu và dựng lại" }) as HTMLButtonElement;
    expect(both.disabled).toBe(true);
    fireEvent.change(area, { target: { value: valid } });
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
    fireEvent.change(screen.getByLabelText("Bản dịch (thô)"), { target: { value: "Giá trị {v1} bằng 3,5 <style id='2'>đây</style>" } });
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

// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { composerPosition, NoteComposer } from "./NoteComposer";

afterEach(cleanup);

const anchor = { top: 300, bottom: 320, left: 100, right: 300 };

describe("NoteComposer", () => {
  it("ghi chú mới: lưu được cả khi để trống (chỉ highlight), lưu xong thì đóng", async () => {
    const onSave = vi.fn(() => null);
    const onClose = vi.fn();
    render(<NoteComposer anchor={anchor} quote="BERT" onSave={onSave} onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "Thêm ghi chú" })).toBeTruthy();
    expect(screen.getByText("BERT")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Lưu" })));
    expect(onSave).toHaveBeenCalledWith("");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("sửa ghi chú cũ: chưa đổi thì không lưu được; Cmd+Enter lưu chữ mới", async () => {
    const onSave = vi.fn(async () => null);
    render(<NoteComposer anchor={anchor} quote="BERT" initial="cũ" onSave={onSave} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Sửa ghi chú" })).toBeTruthy();
    const area = screen.getByLabelText("Ghi chú") as HTMLTextAreaElement;
    expect(area.value).toBe("cũ");
    expect((screen.getByRole("button", { name: "Lưu" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(area, { target: { value: "mới" } });
    await act(async () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter", metaKey: true }));
    expect(onSave).toHaveBeenCalledWith("mới");
  });

  it("lưu hỏng thì giữ ô và chữ, báo lý do; Esc và Hủy đóng không lưu", async () => {
    const onSave = vi.fn(() => "Highlight này đã bị xóa.");
    const onClose = vi.fn();
    render(<NoteComposer anchor={anchor} quote="BERT" onSave={onSave} onClose={onClose} />);
    fireEvent.change(screen.getByLabelText("Ghi chú"), { target: { value: "giữ lại" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Lưu" })));
    expect(screen.getByRole("alert").textContent).toContain("đã bị xóa");
    expect((screen.getByLabelText("Ghi chú") as HTMLTextAreaElement).value).toBe("giữ lại");
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("nằm dưới vùng bám, hoặc trên khi gần đáy; không tràn ra ngoài cửa sổ", () => {
    const vp = { width: 1000, height: 800 };
    expect(composerPosition(anchor, vp)).toEqual({ top: 328, left: 40 });
    expect(composerPosition({ top: 700, bottom: 720, left: 100, right: 300 }, vp).top).toBe(502);
    expect(composerPosition({ top: 300, bottom: 320, left: 990, right: 1000 }, vp).left).toBe(672);
    expect(composerPosition({ top: 300, bottom: 320, left: 0, right: 10 }, vp).left).toBe(8);
  });
});

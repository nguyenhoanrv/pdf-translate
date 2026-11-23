import { describeRecent } from "../ui/Library";
import { describe, expect, it } from "vitest";
import type { RecentView } from "../translate/client";
import { filterLibrary, foldText } from "./library";

const entry = (pdf: string, opened_at: string): RecentView => ({
  pdf,
  out_dir: pdf.replace(/\.pdf$/, "-vi"),
  date: opened_at,
  total_pages: 3,
  model: "m",
  pages: null,
  status: "ok",
  opened_at,
  pdf_exists: true,
  outputs_exist: true,
});

describe("foldText", () => {
  it("bỏ dấu tiếng Việt, đ/Đ thành d, chữ thường", () => {
    expect(foldText("Bài Báo Đầu Tiên")).toBe("bai bao dau tien");
    expect(foldText("ĐƯỜNG ĐI CỦA NGƯỜI")).toBe("duong di cua nguoi");
    expect(foldText("Ỹ ỹ Ữ ự ặ Ẫ ở")).toBe("y y u u a a o");
    expect(foldText("đđĐĐ")).toBe("dddd");
  });

  it("chữ đã dựng sẵn (NFC) và chữ tổ hợp (NFD) cho cùng kết quả", () => {
    const nfc = "Nguyễn Thị Hoà".normalize("NFC");
    const nfd = "Nguyễn Thị Hoà".normalize("NFD");
    expect(nfc).not.toBe(nfd);
    expect(foldText(nfc)).toBe(foldText(nfd));
    expect(foldText(nfc)).toBe("nguyen thi hoa");
  });

  it("gộp khoảng trắng, giữ chữ không có dấu và chữ số", () => {
    expect(foldText("  BERT   2019\tbản  dịch ")).toBe("bert 2019 ban dich");
    expect(foldText("")).toBe("");
    expect(foldText("über café")).toBe("uber cafe");
  });
});

describe("filterLibrary", () => {
  const list = [
    entry("/a/Bài báo BERT.pdf", "2026-11-20T10:00:00+07:00"),
    entry("/a/Đường đi ngắn nhất.pdf", "2026-11-21T09:00:00+07:00"),
    entry("/b/attention-is-all-you-need.pdf", "2026-11-19T08:00:00+07:00"),
    entry("/c/thu muc co dau Bài/khac.pdf", "2026-11-18T08:00:00+07:00"),
    entry("/a/hong-ngay.pdf", "không phải ngày"),
  ];

  it("ô tìm rỗng: mọi mục, xếp theo lần mở gần nhất, ngày hỏng xếp cuối", () => {
    expect(filterLibrary(list, "").map((e) => e.pdf)).toEqual([
      "/a/Đường đi ngắn nhất.pdf",
      "/a/Bài báo BERT.pdf",
      "/b/attention-is-all-you-need.pdf",
      "/c/thu muc co dau Bài/khac.pdf",
      "/a/hong-ngay.pdf",
    ]);
    expect(filterLibrary(list, "   ")).toHaveLength(5);
  });

  it("gõ không dấu, có dấu, hoa thường đều tìm thấy", () => {
    for (const q of ["bai bao", "BÀI BÁO", "bài bao", "Bai Bao bert", "bert"]) expect(filterLibrary(list, q).map((e) => e.pdf), q).toEqual(["/a/Bài báo BERT.pdf"]);
    for (const q of ["duong", "đường", "DUONG DI", "ngan nhat"]) expect(filterLibrary(list, q).map((e) => e.pdf), q).toEqual(["/a/Đường đi ngắn nhất.pdf"]);
  });

  it("chỉ tìm theo tên file, không theo thư mục", () => {
    expect(filterLibrary(list, "thu muc")).toEqual([]);
    expect(filterLibrary(list, "khac").map((e) => e.pdf)).toEqual(["/c/thu muc co dau Bài/khac.pdf"]);
  });

  it("mỗi từ phải có trong tên, không cần đúng thứ tự", () => {
    expect(filterLibrary(list, "need attention").map((e) => e.pdf)).toEqual(["/b/attention-is-all-you-need.pdf"]);
    expect(filterLibrary(list, "attention bert")).toEqual([]);
    expect(filterLibrary(list, "xyz")).toEqual([]);
  });

  it("không đổi mảng đầu vào", () => {
    const copy = [...list];
    filterLibrary(list, "");
    expect(list).toEqual(copy);
  });
});

describe("describeRecent: bản dịch một phần", () => {
  it("N/tổng trang đã dịch, đếm theo tập trang", () => {
    expect(describeRecent({ model: "m", pages: "21-62", total_pages: 634 })).toBe("42/634 trang đã dịch · m");
    expect(describeRecent({ model: null, pages: "1-2,5,9-10", total_pages: 16 })).toBe("5/16 trang đã dịch");
    expect(describeRecent({ model: "m", pages: null, total_pages: 634 })).toBe("634 trang · m");
    expect(describeRecent({ model: null, pages: "1-3", total_pages: null })).toBe("đã dịch trang 1-3");
    expect(describeRecent({ model: null, pages: "x", total_pages: 10 })).toBe("đã dịch trang x trên 10");
  });
});

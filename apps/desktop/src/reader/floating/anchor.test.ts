// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { highlightRect, placeCard, topLimit } from "./anchor";

afterEach(() => {
  document.body.innerHTML = "";
});

const rect = (top: number, bottom: number) => ({ top, bottom, left: 100, right: 200 });

describe("placeCard", () => {
  it("phía trên đủ chỗ thì mở lên trên, chiều cao tối đa là chỗ phía trên", () => {
    expect(placeCard(rect(600, 620), 300, 48, 900)).toEqual({ side: "top", maxHeight: 600 - 48 - 8 - 16 });
  });

  it("phía trên thiếu chỗ và hẹp hơn phía dưới thì mở xuống dưới", () => {
    expect(placeCard(rect(150, 170), 300, 48, 900)).toEqual({ side: "bottom", maxHeight: 900 - 170 - 8 - 16 });
  });

  it("thiếu chỗ cả hai phía: chọn phía rộng hơn, không thấp hơn 160px", () => {
    expect(placeCard(rect(250, 260), 600, 48, 400).side).toBe("top");
    expect(placeCard(rect(60, 380), 600, 48, 400)).toEqual({ side: "bottom", maxHeight: 160 });
  });
});

describe("topLimit và highlightRect", () => {
  it("mép dưới của thanh tiêu đề đang hiện; không có thanh tiêu đề thì 0", () => {
    expect(topLimit()).toBe(0);
    const header = document.createElement("header");
    header.getBoundingClientRect = () => new DOMRect(0, 0, 800, 48);
    document.body.append(header);
    expect(topLimit()).toBe(48);
  });

  it("khung bao mọi ô sáng của một highlight; chưa vẽ thì null", () => {
    expect(highlightRect("h1")).toBeNull();
    for (const [top, left] of [
      [100, 50],
      [120, 40],
    ]) {
      const el = document.createElement("div");
      el.dataset.highlight = "h1";
      el.getBoundingClientRect = () => new DOMRect(left, top, 100, 14);
      document.body.append(el);
    }
    expect(highlightRect("h1")).toEqual({ top: 100, bottom: 134, left: 40, right: 150 });
  });
});

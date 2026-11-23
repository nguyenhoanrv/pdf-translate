import { describe, expect, it } from "vitest";
import { fromRanges, emptySet } from "../pdf/page-set";
import type { Segment } from "./client";
import { DEFAULT_SECONDS_PER_CHAR, DEFAULT_USD_PER_CHAR, IMAGE_PAGE_CHARS, estimate, formatEstimate, wordsOf } from "./estimate";

const seg = (extra: Partial<Segment> = {}): Segment => ({ pages: "1-10", model: "m", finished_at: "x", translate_s: 400, setup_s: 20, glossary_usd: 0.02, translate_usd: 0.4, ...extra });
const flat = (n: number) => (): number | null => n;

describe("wordsOf", () => {
  it("cộng số chữ của các trang được chọn; null khi còn trang chưa đếm", () => {
    expect(wordsOf(fromRanges([[1, 3], [10, 10]]), flat(1000))).toEqual({ chars: 4000, rough: false });
    expect(wordsOf(fromRanges([[1, 3]]), (p) => (p === 2 ? null : 1000))).toBeNull();
    expect(wordsOf(emptySet, flat(1000))).toEqual({ chars: 0, rough: false });
  });
  it("trang ảnh (gần như không có chữ) tính như một trang trung bình và đánh dấu thô", () => {
    expect(wordsOf(fromRanges([[1, 2]]), (p) => (p === 1 ? 5000 : 3))).toEqual({ chars: 5000 + IMAGE_PAGE_CHARS, rough: true });
  });
});

describe("estimate", () => {
  const pages = fromRanges([[11, 20]]);
  it("dùng hệ số của các phần cùng model: USD và thời gian tỷ lệ với số chữ cộng phần cố định", () => {
    const e = estimate({ pages, chars: flat(1000), segments: [{ segment: seg(), chars: 10000 }], model: "m" })!;
    // 10 trang × 1000 chữ = 10000 chữ, bằng đúng phần cũ: translate_usd 0.4 + glossary 0.02; 400 + 20 giây
    expect(e.usd).toBeCloseTo(0.42, 6);
    expect(e.seconds).toBeCloseTo(420, 6);
    expect(e).toMatchObject({ pages: 10, rough: false, learned: true });
    const double = estimate({ pages, chars: flat(2000), segments: [{ segment: seg(), chars: 10000 }], model: "m" })!;
    expect(double.usd).toBeCloseTo(0.82, 6);
    expect(double.seconds).toBeCloseTo(820, 6);
  });
  it("trung bình nhiều phần theo tổng chữ, phần cố định lấy trung bình", () => {
    const e = estimate({
      pages,
      chars: flat(1000),
      segments: [
        { segment: seg({ translate_usd: 0.4, glossary_usd: 0.02, translate_s: 400, setup_s: 20 }), chars: 10000 },
        { segment: seg({ translate_usd: 0.2, glossary_usd: 0.04, translate_s: 100, setup_s: 40 }), chars: 10000 },
      ],
      model: "m",
    })!;
    expect(e.usd).toBeCloseTo(10000 * (0.6 / 20000) + 0.03, 6);
    expect(e.seconds).toBeCloseTo(10000 * (500 / 20000) + 30, 6);
  });
  it("chưa có phần nào cùng model thì dùng hệ số mặc định (BERT)", () => {
    const e = estimate({ pages, chars: flat(1000), segments: [{ segment: seg({ model: "khac" }), chars: 10000 }], model: "m" })!;
    expect(e.learned).toBe(false);
    expect(e.usd).toBeCloseTo(10000 * DEFAULT_USD_PER_CHAR, 9);
    expect(e.seconds).toBeCloseTo(10000 * DEFAULT_SECONDS_PER_CHAR, 6);
    expect(estimate({ pages, chars: flat(1000), segments: [], model: null })!.learned).toBe(false);
    // mặc định phải ra đúng chi phí đo được của BERT: 62 710 chữ → 0,2734 USD, 5,1 phút
    const bert = estimate({ pages: fromRanges([[1, 16]]), chars: flat(62710 / 16), segments: [], model: "m" })!;
    expect(bert.usd).toBeCloseTo(0.2734, 3);
    expect(bert.seconds / 60).toBeCloseTo(5.1, 2);
  });
  it("phần có USD null bị bỏ khỏi phép tính USD; không phần nào có giá thì usd là null", () => {
    const priced = estimate({
      pages,
      chars: flat(1000),
      segments: [
        { segment: seg({ translate_usd: null, glossary_usd: null }), chars: 10000 },
        { segment: seg({ translate_usd: 0.2, glossary_usd: 0.01 }), chars: 10000 },
      ],
      model: "m",
    })!;
    expect(priced.usd).toBeCloseTo(10000 * (0.2 / 10000) + 0.01, 6);
    const none = estimate({ pages, chars: flat(1000), segments: [{ segment: seg({ translate_usd: null, glossary_usd: null }), chars: 10000 }], model: "m" })!;
    expect(none.usd).toBeNull();
    expect(none.seconds).toBeGreaterThan(0);
    expect(formatEstimate(none)).toContain("chưa biết giá");
  });
  it("phần chưa đếm xong chữ không được dùng; đang đếm trang được chọn thì null", () => {
    const e = estimate({ pages, chars: flat(1000), segments: [{ segment: seg(), chars: null }], model: "m" })!;
    expect(e.learned).toBe(false);
    expect(estimate({ pages, chars: () => null, segments: [], model: "m" })).toBeNull();
  });
  it("có trang ảnh thì đánh dấu thô", () => {
    const e = estimate({ pages, chars: (p) => (p === 11 ? 0 : 1000), segments: [], model: "m" })!;
    expect(e.rough).toBe(true);
    expect(formatEstimate(e)).toContain("ước lượng thô");
  });
});

describe("formatEstimate", () => {
  it("dạng \"34 trang · khoảng 0,45 USD · khoảng 6 phút\"", () => {
    expect(formatEstimate({ pages: 34, usd: 0.449, seconds: 360, rough: false, learned: true })).toBe("34 trang · khoảng 0,45 USD · khoảng 6 phút");
    expect(formatEstimate({ pages: 2, usd: 0.004, seconds: 30, rough: false, learned: false })).toBe("2 trang · khoảng dưới 0,01 USD · dưới 2 phút");
  });
});

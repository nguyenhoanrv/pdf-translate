import { describe, expect, it } from "vitest";
import { baseName, defaultOutDir, dirName, joinPath, stem } from "./client";

describe("đường dẫn macOS và Windows", () => {
  it("macOS: tách và ghép bằng /", () => {
    expect(baseName("/Users/a/Bài báo.pdf")).toBe("Bài báo.pdf");
    expect(dirName("/Users/a/b.pdf")).toBe("/Users/a");
    expect(dirName("/b.pdf")).toBe("/");
    expect(defaultOutDir("/Users/a/b.PDF")).toBe("/Users/a/b-vi");
    expect(joinPath("/Users/a/", "x", "run.log")).toBe("/Users/a/x/run.log");
    expect(joinPath("/", "x")).toBe("/x");
  });

  it("Windows: tách theo \\ và ghép lại bằng \\, như Path::join của Rust", () => {
    expect(baseName("C:\\Users\\a\\Bài báo.pdf")).toBe("Bài báo.pdf");
    expect(stem("C:\\Users\\a\\b.pdf")).toBe("b");
    expect(dirName("C:\\Users\\a\\b.pdf")).toBe("C:\\Users\\a");
    expect(dirName("C:\\b.pdf")).toBe("C:\\");
    expect(defaultOutDir("C:\\Users\\a\\b.pdf")).toBe("C:\\Users\\a\\b-vi");
    expect(defaultOutDir("D:\\b.pdf")).toBe("D:\\b-vi");
    expect(joinPath("C:\\Users\\a", ".config", "pdf-translate", "cau-hinh")).toBe("C:\\Users\\a\\.config\\pdf-translate\\cau-hinh");
    expect(joinPath("\\\\server\\share\\dir", "x")).toBe("\\\\server\\share\\dir\\x");
  });
});

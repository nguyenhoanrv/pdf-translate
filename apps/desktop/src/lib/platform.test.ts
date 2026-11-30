import { describe, expect, it } from "vitest";
import { keyHint, platformKeys } from "./platform";

describe("nhãn phím tắt theo nền", () => {
  it("macOS giữ ký hiệu và thứ tự", () => {
    expect(platformKeys(["⇧", "⌘", "G"], true)).toEqual(["⇧", "⌘", "G"]);
    expect(keyHint(["⇧", "⌘", "G"], true)).toBe("⇧⌘G");
    expect(keyHint(["⌘", ","], true)).toBe("⌘,");
  });

  it("Linux không phải Mac: nhãn Ctrl, không ⌘", () => {
    for (const platform of ["Linux x86_64", "Linux aarch64", "Linux armv8l"]) {
      expect(/Mac|iPhone|iPad/i.test(platform)).toBe(false);
    }
    expect(keyHint(["⇧", "⌘", "G"], /Mac|iPhone|iPad/i.test("Linux x86_64"))).toBe("Ctrl+Shift+G");
  });

  it("Windows đổi sang Ctrl, Shift và đặt Ctrl trước", () => {
    expect(platformKeys(["⇧", "⌘", "1"], false)).toEqual(["Ctrl", "Shift", "1"]);
    expect(keyHint(["⇧", "⌘", "G"], false)).toBe("Ctrl+Shift+G");
    expect(keyHint(["⌘", "Enter"], false)).toBe("Ctrl+Enter");
    expect(keyHint(["⇧", "Space"], false)).toBe("Shift+Space");
    expect(keyHint(["→"], false)).toBe("→");
  });
});

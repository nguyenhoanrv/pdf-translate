// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PaneHead } from "./pane-head";

afterEach(cleanup);

const head = (props: Partial<Parameters<typeof PaneHead>[0]> = {}) =>
  render(
    <TooltipProvider>
      <PaneHead side="src" single={false} detail="a.pdf" {...props} />
    </TooltipProvider>,
  );

describe("đầu khung đọc", () => {
  it("ô bản gốc hiện EN khi chưa biết ngôn ngữ và JA khi nguồn là tiếng Nhật", () => {
    const { unmount } = head();
    expect(screen.getByText("EN")).toBeTruthy();
    unmount();
    head({ sourceLang: "ja" });
    expect(screen.getByText("JA")).toBeTruthy();
    expect(screen.queryByText("EN")).toBeNull();
  });

  it("ô bản dịch luôn là VI", () => {
    head({ side: "dst", sourceLang: "ja" });
    expect(screen.getByText("VI")).toBeTruthy();
  });
});

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useGroupRef, usePanelRef, type Layout } from "react-resizable-panels";
import { cn } from "@/lib/utils";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import type { AppState } from "../state/store";
import type { NarrowPane } from "../shell/title-bar";

/** Tỉ lệ khung gốc (phần trăm): mặc định chia đều, kéo trong khoảng 25–75. */
export const SPLIT_DEFAULT = 50;
export const SPLIT_MIN = 25;
export const SPLIT_MAX = 75;

/** Vuốt ngang tối thiểu (px) để chuyển khung; trackpad cộng dồn `deltaX` của `wheel`. */
const SWIPE_PX = 60;
const WHEEL_PX = 90;
const WHEEL_LOCK_MS = 600;

const EVEN: Layout = { left: SPLIT_DEFAULT, right: 100 - SPLIT_DEFAULT };

/** Xem một bên hết vùng đọc ("chỉ bản gốc", "chỉ bản dịch"); null là hai khung. */
export type Solo = NarrowPane | null;

/** Bấm nút hay phím của một bên: đang xem riêng bên đó thì về hai khung, không thì xem riêng nó. */
export const toggleSolo = (current: Solo, side: NarrowPane): Solo => (current === side ? null : side);

/**
 * Có hai khung (bản gốc và khung bản dịch): chế độ Song song, có bản mono hay chưa có bản dịch (khung bản dịch báo trạng thái).
 * Song ngữ, hay bản dịch chỉ có bản dual, là một khung.
 */
export const twoPanes = (view: AppState["view"], translation: AppState["translation"]): boolean =>
  view === "split" && (!translation || translation.mono !== null);

interface Props {
  left: ReactNode;
  right: ReactNode;
  /** Có bản dịch để xem hai khung; không thì khung phải thu về 0. */
  split: boolean;
  /** Cửa sổ hẹp: chỉ hiện một khung (`pane`), vuốt để chuyển. */
  narrow: boolean;
  pane: NarrowPane;
  /**
   * Xem riêng một bên ở cửa sổ rộng: khung kia ẩn, vạch chia ẩn. Bố cục của nhóm khung không đổi (chỉ CSS), nên về hai khung là đúng tỉ lệ cũ.
   * Bỏ qua khi chỉ có một khung (`split` tắt) hay ở cửa sổ hẹp (đã một khung, theo `pane`).
   */
  solo?: Solo;
  /** Vuốt sang trái (`next`, tới bản dịch) hay sang phải (`prev`, về bản gốc). */
  onSwipe(direction: "next" | "prev"): void;
}

/** Khung cuộn ngang được (trang đang phóng to): vuốt ngang trên đó là để cuộn, không phải chuyển khung. */
const pansSideways = (target: EventTarget | null) => {
  const scroller = target instanceof Element ? target.closest("[data-pane-scroll]") : null;
  return !!scroller && scroller.scrollWidth > scroller.clientWidth + 1;
};

/**
 * Hai khung chia bằng vạch kéo được (`react-resizable-panels`): mũi tên đổi 5%, Home/End tới biên, bấm đúp hay Enter về 50%.
 * Xem riêng một bên (`solo`) và cửa sổ hẹp dùng chung cách hiện một khung: hai khung chồng lên nhau (vẫn đủ bề rộng để PDF.js dựng trang và cuộn đồng bộ), chỉ khung `pane` hiện.
 */
export function SplitView({ left, right, split, narrow, pane, solo = null, onSwipe }: Props) {
  const group = useGroupRef();
  const rightPanel = usePanelRef();
  const [leftSize, setLeftSize] = useState(SPLIT_DEFAULT);
  const single = narrow && split;
  const only: Solo = single ? pane : split ? solo : null;

  // Khung phải co về 0 khi chưa có bản dịch. Chạy ở layout effect, trước effect mở file của cha, để PDF.js tính "page-width"
  // theo bề rộng thật.
  useLayoutEffect(() => {
    if (split) rightPanel.current?.resize(`${100 - SPLIT_DEFAULT}%`);
    else rightPanel.current?.collapse();
  }, [split, rightPanel]);

  const reset = () => group.current?.setLayout(EVEN);

  // Vuốt: ngón tay hay bút (chuột thì kéo để chọn chữ), và vuốt hai ngón trên trackpad (`wheel` có `deltaX`).
  const swipeRef = useRef(onSwipe);
  swipeRef.current = onSwipe;
  const groupEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = groupEl.current;
    if (!el || !single) return;
    let start: { x: number; y: number; id: number } | null = null;
    let acc = 0;
    let lockUntil = 0;
    let resetTimer = 0;
    const fire = (dx: number) => swipeRef.current(dx < 0 ? "next" : "prev");
    const down = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || (e.target instanceof Element && e.target.closest("button, a, input, textarea, .pt-ui"))) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    };
    const up = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      start = null;
      if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.3) fire(dx);
    };
    const cancel = () => (start = null);
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.5 || pansSideways(e.target)) return;
      e.preventDefault();
      if (Date.now() < lockUntil) return;
      acc += e.deltaX;
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => (acc = 0), 180);
      if (Math.abs(acc) > WHEEL_PX) {
        // vuốt hai ngón sang trái cho deltaX dương: giống ngón tay kéo trang sang trái
        fire(-acc);
        lockUntil = Date.now() + WHEEL_LOCK_MS;
        acc = 0;
      }
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      el.removeEventListener("wheel", wheel);
      window.clearTimeout(resetTimer);
    };
  }, [single]);

  return (
    <div
      ref={groupEl}
      data-single={only !== null || undefined}
      data-pane={only ?? undefined}
      className={cn(
        "absolute inset-0",
        // một khung: hai khung chồng lên nhau, khung kia ẩn (visibility) nhưng vẫn giữ bố cục
        "data-single:[&_[data-group]>[data-panel]]:absolute data-single:[&_[data-group]>[data-panel]]:inset-0 data-single:[&_[data-group]>[role=separator]]:hidden",
        "data-[pane=src]:[&_[data-group]>#right]:invisible data-[pane=dst]:[&_[data-group]>#left]:invisible",
      )}
    >
    <ResizablePanelGroup orientation="horizontal" groupRef={group} onLayoutChange={(layout) => setLeftSize(Math.round(layout.left ?? SPLIT_DEFAULT))}>
      {/* chưa có bản dịch thì khung trái chiếm hết (khung phải thu về 0) */}
      <ResizablePanel id="left" minSize={`${SPLIT_MIN}%`} maxSize={split ? `${SPLIT_MAX}%` : "100%"} defaultSize={`${SPLIT_DEFAULT}%`}>
        {left}
      </ResizablePanel>
      <ResizableHandle
        className={cn("pt-ui", !split && "hidden")}
        disabled={!split}
        withHandle
        aria-label="Chia khung bản gốc và bản dịch"
        aria-valuetext={`Bản gốc ${leftSize}%`}
        onDoubleClick={reset}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          reset();
        }}
      />
      {/* collapsedThreshold bằng minSize: kéo tay không bao giờ làm sập khung phải; chỉ collapse() trong code mới thu nó về 0 */}
      <ResizablePanel
        id="right"
        panelRef={rightPanel}
        collapsible
        collapsedSize="0%"
        minSize={`${SPLIT_MIN}%`}
        collapsedThreshold={`${SPLIT_MIN}%`}
        maxSize={`${SPLIT_MAX}%`}
        defaultSize={`${100 - SPLIT_DEFAULT}%`}
      >
        {right}
      </ResizablePanel>
    </ResizablePanelGroup>
    </div>
  );
}

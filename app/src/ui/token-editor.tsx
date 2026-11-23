import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { Annotation, Compartment, EditorState } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { cn } from "cn";
import { tokenRanges } from "../state/edits";

/** Nhãn ngắn của chip cho một placeholder/thẻ; chữ thô luôn nằm ở `title`. */
export function tokenLabel(token: string): string {
  const formula = /^\{v?(\p{Nd}+)\}$/u.exec(token);
  if (formula) return `ƒ${formula[1]}`;
  if (token === "<b>") return "B";
  if (token === "</b>") return "/B";
  const style = /^<style\b[^>]*?(\p{Nd}+)[^>]*>$/u.exec(token);
  if (style) return `kiểu ${style[1]}`;
  if (/^<\/style\s*>$/.test(token)) return "/kiểu";
  return token.length > 18 ? `${token.slice(0, 17)}…` : token;
}

class ChipWidget extends WidgetType {
  constructor(readonly token: string) {
    super();
  }
  eq(other: ChipWidget) {
    return other.token === this.token;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-token mx-0.5 inline-block rounded bg-muted px-1 align-baseline font-mono text-[0.8em] leading-snug text-muted-foreground select-none";
    el.textContent = tokenLabel(this.token);
    el.title = `${this.token} (giữ nguyên)`;
    el.dataset.token = this.token;
    return el;
  }
}

const bold = Decoration.mark({ class: "font-bold" });

/** Chip cho mọi placeholder/thẻ (nguyên khối: con trỏ nhảy qua, Backspace xóa cả chip) và chữ đậm giữa `<b>` và `</b>`. */
function build(text: string): { chips: DecorationSet; all: DecorationSet } {
  const ranges = tokenRanges(text);
  const widgets = ranges.map((r) => Decoration.replace({ widget: new ChipWidget(r.text) }).range(r.from, r.to));
  const marks = [];
  let open: number | null = null;
  for (const r of ranges) {
    if (r.text === "<b>") open = r.to;
    else if (r.text === "</b>" && open !== null) {
      if (r.from > open) marks.push(bold.range(open, r.from));
      open = null;
    }
  }
  return { chips: Decoration.set(widgets, true), all: Decoration.set([...widgets, ...marks], true) };
}

const tokens = ViewPlugin.fromClass(
  class {
    chips: DecorationSet;
    decorations: DecorationSet;
    constructor(view: EditorView) {
      ({ chips: this.chips, all: this.decorations } = build(view.state.doc.toString()));
    }
    update(u: ViewUpdate) {
      if (u.docChanged) ({ chips: this.chips, all: this.decorations } = build(u.state.doc.toString()));
    }
  },
  {
    decorations: (v) => v.decorations,
    // Chỉ chip là nguyên khối; vùng chữ đậm thì con trỏ vẫn đi vào được.
    provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.chips ?? Decoration.none),
  },
);

const theme = EditorView.theme({
  "&": { fontSize: "inherit" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.6", maxHeight: "18rem", overflow: "auto" },
  ".cm-content": { padding: "0", caretColor: "var(--foreground)" },
  ".cm-line": { padding: "0" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground": { background: "color-mix(in oklab, var(--primary) 25%, transparent)" },
});

/** Ghi chú của `EditorView.updateListener`: thay đổi do `value` từ ngoài không được báo ngược lại `onChange`. */
const External = Annotation.define<boolean>();

export interface TokenEditorHandle {
  /** Thay vùng chọn bằng `text`, đặt con trỏ ngay sau và lấy focus. */
  insert(text: string): void;
  focus(): void;
}

interface Props {
  value: string;
  onChange(next: string): void;
  /** `id` của phần tử đặt tên cho ô (ô là `contenteditable`, không có `<label for>`). */
  labelledBy?: string;
  invalid?: boolean;
  className?: string;
  ref?: Ref<TokenEditorHandle>;
}

/**
 * Ô sửa chữ có placeholder và thẻ (`{v1}`, `<b>`, `<style id='2'>`…): hiện chúng thành chip nguyên khối, giữ chuỗi thô làm giá trị.
 * Cmd+Enter không bị bắt (nổi bọt lên hộp thoại để lưu); Esc cũng vậy.
 */
export function TokenEditor({ value, onChange, labelledBy, invalid, className, ref }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const attrs = useRef(new Compartment());

  const contentAttributes = (): Record<string, string> => ({
    role: "textbox",
    "aria-multiline": "true",
    spellcheck: "false",
    ...(labelledBy ? { "aria-labelledby": labelledBy } : {}),
    ...(invalid ? { "aria-invalid": "true" } : {}),
  });

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const v = new EditorView({
      parent: host.current ?? undefined,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          // Mod-Enter mặc định chèn dòng trống; ở đây nó phải nổi bọt lên hộp thoại để lưu.
          keymap.of([...defaultKeymap.filter((k) => k.key !== "Mod-Enter"), ...historyKeymap]),
          EditorView.lineWrapping,
          tokens,
          theme,
          attrs.current.of(EditorView.contentAttributes.of(contentAttributes())),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.annotation(External))) onChangeRef.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // chỉ tạo một lần; giá trị và thuộc tính sau đó đồng bộ ở hai effect dưới
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value }, annotations: External.of(true) });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: attrs.current.reconfigure(EditorView.contentAttributes.of(contentAttributes())) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labelledBy, invalid]);

  useImperativeHandle(ref, () => ({
    insert(text) {
      const v = view.current;
      if (!v) return;
      const { from, to } = v.state.selection.main;
      v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, scrollIntoView: true });
      v.focus();
    },
    focus: () => view.current?.focus(),
  }));

  return (
    <div
      ref={host}
      data-slot="token-editor"
      aria-invalid={invalid || undefined}
      className={cn(
        "min-h-16 w-full rounded-lg border border-input px-2.5 py-2 text-base transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        className,
      )}
    />
  );
}

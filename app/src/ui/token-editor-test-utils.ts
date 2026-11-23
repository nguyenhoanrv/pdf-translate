import { EditorView } from "@codemirror/view";
import { act } from "@testing-library/react";

/**
 * CodeMirror đo bố cục bằng Range; happy-dom không tính bố cục nên các hàm đo phải trả hộp rỗng.
 * happy-dom còn phát `selectionchange` ngay trong lúc CodeMirror đang cập nhật (CodeMirror báo "update in progress"), và
 * phát lại sau mỗi lần CodeMirror đặt vùng chọn DOM (vòng lặp không dứt khi dời sang tác vụ sau). Trình duyệt thật không như vậy.
 * Test điều khiển ô bằng giao dịch và phím, không cần sự kiện này, nên bỏ nó đi. Gọi trong `beforeAll`.
 */
export function stubRangeLayout() {
  const dispatch = document.dispatchEvent.bind(document);
  document.dispatchEvent = (event: Event) => (event.type === "selectionchange" ? true : dispatch(event));
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) } as DOMRect;
  Range.prototype.getBoundingClientRect = () => rect;
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
}

export const editorView = () => EditorView.findFromDOM(document.querySelector(".cm-editor") as HTMLElement)!;
export const editorText = () => editorView().state.doc.toString();
/** Thay toàn bộ chữ trong ô như người dùng gõ: giao dịch của người dùng nên ô báo `onChange`. */
export const typeInEditor = (value: string) => act(() => editorView().dispatch({ changes: { from: 0, to: editorView().state.doc.length, insert: value } }));
export const moveCursor = (anchor: number) => act(() => editorView().dispatch({ selection: { anchor } }));

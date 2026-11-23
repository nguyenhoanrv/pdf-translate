// Hiển thị câu trả lời của LLM (Explain, Chat, ghi chú đã lưu) dạng markdown AN TOÀN.
//
// Câu trả lời có thể mang chữ do người viết PDF cài vào (lệnh độc trong tài liệu), nên coi là dữ liệu không tin cậy:
// - không bao giờ dùng innerHTML hay dangerouslySetInnerHTML, không dùng rehype-raw: mọi thứ thành phần tử React;
// - HTML thô trong câu trả lời hiện nguyên văn thành chữ (react-markdown không bật `skipHtml`);
// - link chỉ hiện nhãn thành chữ, không có thẻ <a>; `urlTransform` trả rỗng cho mọi URL;
// - ảnh không bao giờ được tải: chỉ hiện chữ alt;
// - chỉ các thẻ trong danh sách cho phép được dựng, và mỗi thẻ chỉ nhận phần con: mọi thuộc tính (id, class, style, href...)
//   bị bỏ, nên footnote hay task list của GFM không tạo `id` hay `<input>` do chữ trong PDF chọn;
// - tiêu đề h1 đến h6 thành đoạn đậm như chữ thường, để không dựng được "thông báo" lớn giả dạng của app.
import { Component, createElement, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

type Children = { children?: ReactNode };

/** Thẻ chỉ nhận phần con, bỏ mọi thuộc tính khác mà trình phân tích gắn vào (id, className, style, href, node...). */
const only =
  (tag: string, className?: string) =>
  ({ children }: Children) =>
    createElement(tag, { className }, children);

const Plain = ({ children }: Children) => <span>{children}</span>;
const Heading = ({ children }: Children) => (
  <p>
    <strong>{children}</strong>
  </p>
);

const components: Components = {
  p: only("p"),
  strong: only("strong"),
  em: only("em"),
  del: only("del"),
  code: only("code"),
  pre: only("pre"),
  ul: only("ul", "list-disc pl-5"),
  ol: only("ol", "list-decimal pl-5"),
  li: only("li"),
  blockquote: only("blockquote", "border-l-2 pl-3"),
  table: only("table"),
  thead: only("thead"),
  tbody: only("tbody"),
  tr: only("tr"),
  th: only("th"),
  td: only("td"),
  span: only("span"),
  a: Plain,
  img: ({ alt }) => <span>{alt}</span>,
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
};

const allowedElements = [
  "p", "strong", "em", "del", "code", "pre", "ul", "ol", "li", "blockquote", "br", "table", "thead", "tbody", "tr", "th", "td", "span",
  "a", "img", "h1", "h2", "h3", "h4", "h5", "h6",
];

/**
 * react-markdown dựng cây bằng đệ quy: đầu vào lồng quá sâu (`> > > …` hay `- - - …` vài nghìn cấp, vài KB chữ) làm tràn ngăn xếp
 * và ném `RangeError` lúc render. Không có chốt chặn thì cả cửa sổ trắng, và câu trả lời đã lưu (chat, ghi chú) làm lỗi lặp lại mỗi
 * lần mở lại. Lỗi render thì hiện đúng chữ gốc dạng chữ thường; chữ đổi (đang stream) thì thử dựng lại.
 */
class MarkdownBoundary extends Component<{ text: string; children: ReactNode }, { failed: boolean; text: string }> {
  state = { failed: false, text: this.props.text };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps(props: { text: string }, state: { failed: boolean; text: string }) {
    return props.text === state.text ? null : { failed: false, text: props.text };
  }
  render() {
    return this.state.failed ? <div className="whitespace-pre-wrap">{this.props.text}</div> : this.props.children;
  }
}

/** Câu trả lời của LLM, hiển thị an toàn (xem đầu file). */
export function SafeMarkdown({ text }: { text: string }) {
  return (
    <MarkdownBoundary text={text}>
      <div>
        <Markdown remarkPlugins={[remarkGfm, remarkBreaks]} urlTransform={() => ""} allowedElements={allowedElements} unwrapDisallowed components={components}>
          {text}
        </Markdown>
      </div>
    </MarkdownBoundary>
  );
}

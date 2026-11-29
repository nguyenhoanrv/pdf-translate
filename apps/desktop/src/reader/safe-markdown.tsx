// Renders LLM answers (Explain, Chat, saved notes) as SAFE markdown.
//
// An answer may carry text planted by the PDF's author (malicious instructions in the document), so it is treated as untrusted data:
// - never use innerHTML or dangerouslySetInnerHTML, no rehype-raw: everything becomes React elements;
// - raw HTML in the answer is shown verbatim as text (react-markdown does not enable `skipHtml`);
// - links show only their label as text, with no <a> tag; `urlTransform` returns empty for every URL;
// - images are never loaded: only the alt text is shown;
// - only allow-listed tags are rendered, and each tag receives only its children: every attribute (id, class, style, href...)
//   is dropped, so GFM footnotes or task lists cannot create an `id` or `<input>` chosen by text in the PDF;
// - headings h1 to h6 become bold paragraphs like normal text, so no large fake "notice" in the app's style can be built.
import { Component, createElement, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

type Children = { children?: ReactNode };

/** A tag that receives only its children, dropping every other attribute the parser attaches (id, className, style, href, node...). */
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
 * react-markdown builds the tree recursively: overly nested input (`> > > …` or `- - - …` a few thousand levels deep, a few KB of
 * text) overflows the stack and throws `RangeError` during render. Without a boundary the whole window goes blank, and a saved
 * answer (chat, note) repeats the crash on every reopen. On a render error show the original text as plain text; when the text
 * changes (still streaming) try rendering again.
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

/** An LLM answer, rendered safely (see the top of the file). */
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

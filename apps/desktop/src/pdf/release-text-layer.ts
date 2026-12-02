// Free the text layer of a page that PDF.js drops from its render buffer.
//
// PDF.js keeps about 10 rendered pages per viewer; a page leaving that buffer goes through `PDFPageView.destroy()`, which removes its text
// layer from the DOM. But each page view owns one `TextHighlighter` for the whole life of the document, and `TextHighlighter.disable()` keeps
// its `textDivs` (the page's text spans) and `textContentItemsStr`. So the detached text layer of every page ever shown stays in memory:
// memory grows with the number of pages read, and the webview slows down until it freezes (measured on WebKit: 0.7 GB → 1.6 GB and
// 40 → 6 frames per second over 300 pages; flat with this release). Seen in pdfjs-dist 6.5.438.
//
// `_textHighlighter` is a lazy getter that stores the instance as an own property on first use; reading the own property only, so a page
// that never had a text layer does not get one created here. The next render calls `setTextMapping` with the new spans before `enable()`.

interface PageViewLike {
  destroy(): void;
}

interface HighlighterLike {
  textDivs: unknown;
  textContentItemsStr: unknown;
}

const PATCHED = Symbol.for("twinlex.releaseTextLayerOnDestroy");

export function releaseTextLayerOnDestroy(PageView: { prototype: PageViewLike }): void {
  const proto = PageView.prototype as PageViewLike & { [PATCHED]?: true };
  const destroy = proto.destroy;
  if (typeof destroy !== "function" || proto[PATCHED]) return;
  proto[PATCHED] = true;
  proto.destroy = function (this: PageViewLike) {
    destroy.call(this);
    const highlighter = Object.getOwnPropertyDescriptor(this, "_textHighlighter")?.value as HighlighterLike | undefined;
    if (!highlighter) return;
    highlighter.textDivs = null;
    highlighter.textContentItemsStr = null;
  };
}

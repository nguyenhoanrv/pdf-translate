// Page thumbnails for the Pages tab, rendered from the PDF.js document already open in the pane (the file is not re-read).
//
// - Renders one image at a time (a queue), only once the page's cell enters the viewport (the component calls `load`).
// - Shares the safety limits of the Library cover (`doc-cover.ts`): a per-image timeout and a maximum canvas size; failed
//   images are remembered so they are not retried during this open.
// - Keeps at most `MAX_THUMBS` images (drops the least recently used one and revokes its URL).
import type { PDFDocumentProxy } from "pdfjs-dist";
import { CANVAS_MAX_BYTES, COVER_TIMEOUT_MS } from "../../library/doc-cover";

/** Thumbnail width (image px, already including Retina pixel density). */
export const THUMB_WIDTH = 240;
export const MAX_THUMBS = 400;

/** Image URL, or null when the page could not be rendered. */
export type Thumb = string | null;

export interface ThumbDeps {
  /** Renders page `page` (1-based) to an image; `signal` is aborted on timeout (PDF.js must stop). */
  render(doc: PDFDocumentProxy, page: number, signal: AbortSignal): Promise<string>;
  revoke(url: string): void;
  timeoutMs?: number;
  max?: number;
}

export interface ThumbLoader {
  /** The page's image; repeated calls render only once. Never throws. */
  load(doc: PDFDocumentProxy, page: number): Promise<Thumb>;
  /** An already rendered image (to show immediately); undefined when not rendered yet. */
  peek(doc: PDFDocumentProxy, page: number): Thumb | undefined;
}

const keyOf = (doc: PDFDocumentProxy, page: number) => `${doc.fingerprints[0] ?? ""}:${page}`;

export function createThumbLoader(deps: ThumbDeps): ThumbLoader {
  const timeoutMs = deps.timeoutMs ?? COVER_TIMEOUT_MS;
  const max = deps.max ?? MAX_THUMBS;
  const pending = new Map<string, Promise<Thumb>>();
  /** Rendered images in usage order (Map keeps insertion order: the first is the least recently used). */
  const done = new Map<string, Thumb>();
  let tail: Promise<unknown> = Promise.resolve();

  const remember = (key: string, thumb: Thumb) => {
    done.delete(key);
    done.set(key, thumb);
    while (done.size > max) {
      const [oldest, url] = done.entries().next().value as [string, Thumb];
      done.delete(oldest);
      pending.delete(oldest);
      if (url) deps.revoke(url);
    }
  };

  async function build(doc: PDFDocumentProxy, page: number): Promise<Thumb> {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        abort.abort();
        reject(new Error(`quá ${timeoutMs} ms`));
      }, timeoutMs);
    });
    try {
      return await Promise.race([deps.render(doc, page, abort.signal), expired]);
    } catch (error) {
      console.warn(`Không dựng được ảnh trang ${page}:`, error);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    load(doc, page) {
      const key = keyOf(doc, page);
      if (done.has(key)) {
        const thumb = done.get(key) ?? null;
        remember(key, thumb);
        return Promise.resolve(thumb);
      }
      const known = pending.get(key);
      if (known) return known;
      const next = tail.then(() => build(doc, page));
      tail = next.catch(() => undefined);
      const settled = next.then((thumb) => {
        if (pending.get(key) === settled) {
          pending.delete(key);
          remember(key, thumb);
        }
        return thumb;
      });
      pending.set(key, settled);
      return settled;
    },
    peek: (doc, page) => done.get(keyOf(doc, page)),
  };
}

/** Renders one page with PDF.js to a small JPEG; the canvas never exceeds `CANVAS_MAX_BYTES`. */
async function renderPage(doc: PDFDocumentProxy, pageNumber: number, signal: AbortSignal): Promise<string> {
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  let scale = THUMB_WIDTH / base.width;
  // a very long page (a scroll) still keeps the canvas under the limit
  const bytes = base.width * scale * base.height * scale * 4;
  if (bytes > CANVAS_MAX_BYTES) scale *= Math.sqrt(CANVAS_MAX_BYTES / bytes);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const task = page.render({ canvas, viewport });
  const stop = () => task.cancel();
  signal.addEventListener("abort", stop, { once: true });
  try {
    await task.promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (!blob) throw new Error("canvas không xuất được ảnh");
    return URL.createObjectURL(blob);
  } finally {
    signal.removeEventListener("abort", stop);
    canvas.width = canvas.height = 0;
  }
}

/** The app-wide shared page thumbnail renderer. */
export const pageThumbs: ThumbLoader = createThumbLoader({ render: renderPage, revoke: (url) => URL.revokeObjectURL(url) });

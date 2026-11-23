import { getDocument, GlobalWorkerOptions, type PDFDocumentLoadingTask, type PDFDocumentProxy } from "pdfjs-dist";
import { EventBus, GenericL10n, LinkTarget, PDFFindController, PDFLinkService, PDFViewer } from "pdfjs-dist/web/pdf_viewer.mjs";
import "pdfjs-dist/web/pdf_viewer.css";
import "./pdf-layer.css";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerUrl;

export interface PdfPane {
  container: HTMLDivElement;
  viewer: PDFViewer;
  eventBus: EventBus;
  linkService: PDFLinkService;
  findController: PDFFindController;
  doc: PDFDocumentProxy | null;
  task: PDFDocumentLoadingTask | null;
  /** Mở PDF từ bytes; resolve khi các trang đã được dựng khung và zoom đã áp. */
  load(data: Uint8Array, scale?: string): Promise<PDFDocumentProxy>;
  close(): Promise<void>;
}

/**
 * Tạo một khung PDF.js trong `container`. Container phải có `position: absolute` và `overflow: auto`
 * (PDFViewer đo kích thước và vị trí cuộn từ chính phần tử này).
 */
export function createPane(container: HTMLDivElement): PdfPane {
  const viewerEl = document.createElement("div");
  viewerEl.className = "pdfViewer";
  container.replaceChildren(viewerEl);

  const eventBus = new EventBus();
  // Link ngoài phải mang target="_blank": plugin opener của Tauri chỉ chặn loại link này để mở bằng trình duyệt mặc
  // của máy. Không có target, webview sẽ tự điều hướng ngay trong app.
  const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK });
  const findController = new PDFFindController({ linkService, eventBus });
  const viewer = new PDFViewer({ container, viewer: viewerEl, eventBus, linkService, findController, l10n: new GenericL10n("vi") });
  linkService.setViewer(viewer);
  // pdf.js chỉ giải phóng bộ nhớ khi rảnh nếu bên nhúng nối onIdle (viewer.html của pdf.js cũng làm vậy).
  (viewer.renderingQueue as unknown as { onIdle: () => void }).onIdle = () => {
    viewer.cleanup();
    void pane.doc?.cleanup();
  };

  const pane: PdfPane = {
    container,
    viewer,
    eventBus,
    linkService,
    findController,
    doc: null,
    task: null,
    async load(data, scale = "page-width") {
      await pane.close();
      pane.task = getDocument({ data });
      const doc = await pane.task.promise;
      const ready = new Promise<void>((resolve) => eventBus.on("pagesinit", () => resolve(), { once: true }));
      viewer.setDocument(doc);
      linkService.setDocument(doc, null);
      await ready;
      viewer.currentScaleValue = scale;
      pane.doc = doc;
      return doc;
    },
    async close() {
      if (!pane.doc) return;
      viewer.setDocument(null);
      linkService.setDocument(null, null);
      await pane.task?.destroy();
      pane.doc = null;
      pane.task = null;
    },
  };
  return pane;
}

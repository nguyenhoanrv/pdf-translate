import { getDocument, GlobalWorkerOptions, type PDFDocumentLoadingTask, type PDFDocumentProxy } from "pdfjs-dist";
import { PDFJS_ASSETS } from "./pdfjs-assets";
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
  // Trang tải dần (kiểu ở pdf-layer.css): trang vẽ xong thì mang data-pt-ready để hết lấp lánh và hiện dần. PDF.js giữ div của trang khi
  // vẽ lại (đổi zoom), nên dấu chỉ đặt một lần mỗi trang.
  eventBus.on("pagerendered", ({ pageNumber }: { pageNumber: number }) => {
    viewer.getPageView(pageNumber - 1)?.div?.setAttribute("data-pt-ready", "");
  });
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
      // Khung chờ lúc PDF.js còn đọc file. PDF.js chỉ xóa nội dung của viewerEl khi thay một tài liệu đang mở, còn tài liệu đầu
      // tiên (và mọi lần mở sau close()) thì các trang được nối vào sau khung chờ: khung chờ phải tự gỡ, nếu không nó nằm lại thành
      // hai trang trắng ở đầu tài liệu.
      const skeletons = Array.from({ length: 2 }, () => {
        const el = document.createElement("div");
        el.className = "pt-skeleton";
        el.setAttribute("aria-hidden", "true");
        return el;
      });
      viewerEl.replaceChildren(...skeletons);
      container.setAttribute("aria-busy", "true");
      const settle = () => {
        for (const el of skeletons) el.remove();
        container.removeAttribute("aria-busy");
      };
      try {
        pane.task = getDocument({ data, ...PDFJS_ASSETS });
        const doc = await pane.task.promise;
        const ready = new Promise<void>((resolve) => eventBus.on("pagesinit", () => resolve(), { once: true }));
        viewer.setDocument(doc);
        linkService.setDocument(doc, null);
        await ready;
        // gỡ khung chờ trước khi áp tỉ lệ: PDF.js cuộn tới trang hiện tại theo vị trí đo lúc áp, khung chờ còn đó thì lệch
        settle();
        viewer.currentScaleValue = scale;
        pane.doc = doc;
        return doc;
      } finally {
        settle();
      }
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

// Tài nguyên của pdfjs-dist mà PDF tiếng Nhật cần: PDF dùng font CJK không nhúng hay CMap Adobe (UniJIS-UCS2-H...) chỉ đọc được chữ khi pdf.js
// tìm được CMap; không có `cMapUrl` thì `getTextContent` trả chuỗi rỗng và tô sáng chéo, chọn chữ, tìm kiếm đều trống. `vite.config.ts` chép các thư mục
// này từ pdfjs-dist vào `dist/pdfjs/` (khoảng 3,8 MB); đường dẫn tuyệt đối từ gốc của app nên đúng cả ở `tauri://localhost` (macOS) lẫn
// `http://tauri.localhost` (Windows) và trong worker. Đường dẫn kết thúc bằng `/` như pdf.js đòi.
const BASE = import.meta.env.BASE_URL;

/** Tùy chọn dùng chung cho mọi lời gọi `getDocument` của app. */
export const PDFJS_ASSETS = {
  cMapUrl: `${BASE}pdfjs/cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${BASE}pdfjs/standard_fonts/`,
  wasmUrl: `${BASE}pdfjs/wasm/`,
  iccUrl: `${BASE}pdfjs/iccs/`,
} as const;

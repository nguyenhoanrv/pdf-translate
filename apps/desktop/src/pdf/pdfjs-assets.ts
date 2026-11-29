// pdfjs-dist assets that Japanese PDFs need: a PDF using non-embedded CJK fonts or Adobe CMaps (UniJIS-UCS2-H...) only yields text when pdf.js
// can find the CMap; without `cMapUrl`, `getTextContent` returns empty strings and cross-highlighting, text selection and search all come up empty.
// `vite.config.ts` copies these folders from pdfjs-dist into `dist/pdfjs/` (about 3.8 MB); paths are absolute from the app root, so they work both on
// `tauri://localhost` (macOS) and `http://tauri.localhost` (Windows) and inside the worker. Paths end with `/` as pdf.js requires.
const BASE = import.meta.env.BASE_URL;

/** Options shared by every `getDocument` call in the app. */
export const PDFJS_ASSETS = {
  cMapUrl: `${BASE}pdfjs/cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${BASE}pdfjs/standard_fonts/`,
  wasmUrl: `${BASE}pdfjs/wasm/`,
  iccUrl: `${BASE}pdfjs/iccs/`,
} as const;

import { defineConfig, normalizePath } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;
const pdfjsDir = path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
// Test so giờ hiển thị ("đọc lúc 09:00 hôm nay") theo giờ Việt Nam; máy CI chạy giờ UTC. Đặt trước khi vitest tạo worker.
if (process.env.VITEST) process.env.TZ = "Asia/Ho_Chi_Minh";

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [
    react(),
    tailwindcss(),
    // CMap, font chuẩn, wasm và hồ sơ màu của pdf.js (xem src/pdf/pdfjs-assets.ts): PDF tiếng Nhật không đọc được chữ nếu thiếu CMap
    viteStaticCopy({
      // npm workspaces đưa pdfjs-dist lên node_modules ở gốc repo, nên lấy thư mục gói bằng cách resolve thay vì đường dẫn cố định.
      // Các thư mục này phẳng (không có thư mục con), nên chép phẳng vào pdfjs/<dir>.
      targets: ["cmaps", "standard_fonts", "wasm", "iccs"].map((dir) => ({ src: normalizePath(path.join(pdfjsDir, dir, "*")), dest: `pdfjs/${dir}`, rename: { stripBase: true } })),
    }),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));

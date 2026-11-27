import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;
// Test so giờ hiển thị ("đọc lúc 09:00 hôm nay") theo giờ Việt Nam; máy CI chạy giờ UTC. Đặt trước khi vitest tạo worker.
if (process.env.VITEST) process.env.TZ = "Asia/Ho_Chi_Minh";

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [
    react(),
    tailwindcss(),
    // CMap, font chuẩn, wasm và hồ sơ màu của pdf.js (xem src/pdf/pdfjs-assets.ts): PDF tiếng Nhật không đọc được chữ nếu thiếu CMap
    viteStaticCopy({
      targets: ["cmaps", "standard_fonts", "wasm", "iccs"].map((dir) => ({ src: `node_modules/pdfjs-dist/${dir}/*`, dest: `pdfjs/${dir}`, rename: { stripBase: 3 } })),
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

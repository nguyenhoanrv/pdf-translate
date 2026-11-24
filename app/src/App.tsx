import { useState } from "react";
import { readStoredTheme, ThemeProvider } from "./components/theme-provider";
import { Toaster } from "./components/ui/sonner";
import { AppShell, type Screen } from "./shell/app-shell";
import { useController } from "./state/controller";

/** Chọn màn theo trạng thái: chưa mở tài liệu là Thư viện, mở rồi là Trình đọc. */
function App() {
  const controller = useController();
  const { state } = controller;
  // Trước khi settings.json nạp xong giữ chủ đề của lần chạy trước (main.tsx đã áp nó), để khỏi nháy sang `system`.
  const [storedTheme] = useState(readStoredTheme);
  const theme = state.settingsLoaded ? state.settings.theme : storedTheme;
  const screen: Screen = state.doc ? "reader" : "library";
  return (
    <ThemeProvider theme={theme}>
      <AppShell controller={controller} screen={screen} />
      <Toaster position="bottom-right" visibleToasts={3} />
    </ThemeProvider>
  );
}

export default App;

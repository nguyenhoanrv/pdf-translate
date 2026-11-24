import { useEffect, useState } from "react";
import { readStoredTheme, ThemeProvider } from "./components/theme-provider";
import { Toaster } from "./components/ui/sonner";
import { OnboardingScreen } from "./onboarding/onboarding-screen";
import { useOnboarding } from "./onboarding/use-onboarding";
import { AppShell, type Screen } from "./shell/app-shell";
import { useController } from "./state/controller";

/** Chọn màn theo trạng thái: chưa mở tài liệu là Thư viện (hay Thống kê khi người dùng mở nó), mở rồi là Trình đọc. */
function App() {
  const controller = useController();
  const { state } = controller;
  // Trước khi settings.json nạp xong giữ chủ đề của lần chạy trước (main.tsx đã áp nó), để khỏi nháy sang `system`.
  const [storedTheme] = useState(readStoredTheme);
  const theme = state.settingsLoaded ? state.settings.theme : storedTheme;
  // Màn Thống kê mở từ Thư viện; mở một tài liệu thì rời Thống kê để đóng tài liệu là về Thư viện
  const [statsOpen, setStatsOpen] = useState(false);
  useEffect(() => {
    if (state.doc) setStatsOpen(false);
  }, [state.doc]);
  const screen: Screen = state.doc ? "reader" : statsOpen ? "stats" : "library";
  // Màn chào: tự hiện khi thiếu file cấu hình, key hay lõi; mở lại từ Cài đặt
  const onboarding = useOnboarding(state);
  return (
    <ThemeProvider theme={theme}>
      {onboarding.open ? (
        <OnboardingScreen controller={controller} onClose={onboarding.close} />
      ) : (
        <AppShell controller={controller} screen={screen} onStats={setStatsOpen} onOnboarding={onboarding.show} />
      )}
      <Toaster position="bottom-right" visibleToasts={3} />
    </ThemeProvider>
  );
}

export default App;

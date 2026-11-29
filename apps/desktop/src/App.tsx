import { useEffect, useState } from "react";
import { readStoredTheme, ThemeProvider } from "./components/theme-provider";
import { Toaster } from "./components/ui/sonner";
import { OnboardingScreen } from "./onboarding/onboarding-screen";
import { useOnboarding } from "./onboarding/use-onboarding";
import { AppShell, type Screen } from "./shell/app-shell";
import { useController } from "./state/controller";

/** Picks the screen from state: with no document open it is the Library (or Stats when the user opens it); once one is open it is the Reader. */
function App() {
  const controller = useController();
  const { state } = controller;
  // Until settings.json finishes loading, keep the previous run's theme (main.tsx already applied it), so it does not flash to `system`.
  const [storedTheme] = useState(readStoredTheme);
  const theme = state.settingsLoaded ? state.settings.theme : storedTheme;
  // The Stats screen opens from the Library; opening a document leaves Stats so that closing the document goes back to the Library
  const [statsOpen, setStatsOpen] = useState(false);
  useEffect(() => {
    if (state.doc) setStatsOpen(false);
  }, [state.doc]);
  const screen: Screen = state.doc ? "reader" : statsOpen ? "stats" : "library";
  // Welcome screen: shows itself when the config file, the key or the core is missing; reopened from Settings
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

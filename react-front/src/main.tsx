import ReactDOM from "react-dom/client";
import { Desktop } from "./shell/Desktop";
import { ExperimentalSettingsProvider } from "./settings/ExperimentalSettingsContext";
import { LiquidGlassFilter } from "./shell/LiquidGlassFilter";
import { initializeSessionLock } from "./shell/SessionLockService";

initializeSessionLock();
import "./styles.css";
import "./desktop-refresh.css";
import "./signin.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <ExperimentalSettingsProvider>
    <LiquidGlassFilter />
    <Desktop />
  </ExperimentalSettingsProvider>,
);

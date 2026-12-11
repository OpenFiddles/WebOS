import ReactDOM from "react-dom/client";
import { Desktop } from "./shell/Desktop";
import { ExperimentalSettingsProvider } from "./settings/ExperimentalSettingsContext";
import { initializeSessionLock } from "./shell/SessionLockService";

initializeSessionLock();
import "./styles.css";
import "./desktop-refresh.css";
import "./signin.css";
import "./interface-polish.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <ExperimentalSettingsProvider>
    <Desktop />
  </ExperimentalSettingsProvider>,
);

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export const EXPERIMENTAL_SETTINGS_KEY = "openfiddles_webos_experimental";

export type ExperimentalSettings = {
  enabled: boolean;
  viscosity: number;
  magneticDroplet: boolean;
};

type ExperimentalSettingsContextValue = {
  settings: ExperimentalSettings;
  updateSettings: (patch: Partial<ExperimentalSettings>) => void;
  resetSettings: () => void;
};

const DEFAULT_SETTINGS: ExperimentalSettings = { enabled: false, viscosity: 55, magneticDroplet: true };
const ExperimentalSettingsContext = createContext<ExperimentalSettingsContextValue | null>(null);

function readSettings(): ExperimentalSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(EXPERIMENTAL_SETTINGS_KEY) || "null");
    if (!parsed || typeof parsed !== "object") return DEFAULT_SETTINGS;
    const value = parsed as Record<string, unknown>;
    return {
      enabled: value.enabled === true,
      viscosity: typeof value.viscosity === "number" && Number.isFinite(value.viscosity)
        ? Math.min(100, Math.max(0, Math.round(value.viscosity))) : DEFAULT_SETTINGS.viscosity,
      magneticDroplet: value.magneticDroplet !== false,
    };
  } catch { return DEFAULT_SETTINGS; }
}

export function ExperimentalSettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<ExperimentalSettings>(readSettings);
  const updateSettings = useCallback((patch: Partial<ExperimentalSettings>) => {
    setSettings((current) => ({
      ...current, ...patch,
      viscosity: patch.viscosity === undefined ? current.viscosity
        : Math.min(100, Math.max(0, Math.round(patch.viscosity))),
    }));
  }, []);
  const resetSettings = useCallback(() => setSettings(DEFAULT_SETTINGS), []);

  useEffect(() => {
    try { localStorage.setItem(EXPERIMENTAL_SETTINGS_KEY, JSON.stringify(settings)); }
    catch (error) { console.warn("[WebOS Experimental Labs] Settings could not be persisted", error); }
    document.documentElement.dataset.webosExperimentalGlass = String(settings.enabled);
    document.documentElement.style.setProperty("--webos-liquid-intensity", String(settings.viscosity / 100));
    window.dispatchEvent(new CustomEvent("webos:experimental-settings-changed", { detail: settings }));
  }, [settings]);

  useEffect(() => {
    const sync = (next: ExperimentalSettings) => {
      setSettings(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === EXPERIMENTAL_SETTINGS_KEY) sync(readSettings());
    };
    const onLocalChange = (event: Event) => {
      const detail = (event as CustomEvent<ExperimentalSettings>).detail;
      if (detail && typeof detail === "object") sync({
        enabled: detail.enabled === true,
        viscosity: Math.min(100, Math.max(0, Math.round(Number(detail.viscosity) || 0))),
        magneticDroplet: detail.magneticDroplet !== false,
      });
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("webos:experimental-settings-changed", onLocalChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("webos:experimental-settings-changed", onLocalChange);
    };
  }, []);

  const value = useMemo(() => ({ settings, updateSettings, resetSettings }), [settings, updateSettings, resetSettings]);
  return <ExperimentalSettingsContext.Provider value={value}>{children}</ExperimentalSettingsContext.Provider>;
}

export function useExperimentalSettings(): ExperimentalSettingsContextValue {
  const context = useContext(ExperimentalSettingsContext);
  if (!context) throw new Error("useExperimentalSettings must be used inside ExperimentalSettingsProvider.");
  return context;
}

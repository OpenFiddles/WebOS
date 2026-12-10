import { useEffect, useMemo, useState } from "react";
import "./VisualCSSInspector.css";

type TargetId = "desktop" | "window" | "titlebar" | "windowBody" | "taskbar" | "dock" | "launcher";
type PropertyId = "backgroundColor" | "color" | "borderColor" | "borderRadius" | "opacity" | "blur" | "padding" | "fontSize" | "gap";
type Values = Partial<Record<PropertyId, string>>;
type Profile = Partial<Record<TargetId, Values>>;

const STORAGE_KEY = "webos-visual-css-profile-v1";
const targets: { id: TargetId; label: string; selector: string }[] = [
  { id: "desktop", label: "Desktop surface", selector: "#Desktop" },
  { id: "window", label: "Application window", selector: ".window-shell" },
  { id: "titlebar", label: "Window title bar", selector: ".window-titlebar" },
  { id: "windowBody", label: "Window content", selector: ".window-body" },
  { id: "taskbar", label: "Taskbar", selector: "#taskbar" },
  { id: "dock", label: "Application dock", selector: "#dock" },
  { id: "launcher", label: "Launcher panel", selector: ".LauncherInner" }
];
const properties: { id: PropertyId; label: string; kind: "color" | "number"; unit?: string; min?: number; max?: number; step?: number }[] = [
  { id: "backgroundColor", label: "Background color", kind: "color" },
  { id: "color", label: "Text color", kind: "color" },
  { id: "borderColor", label: "Border color", kind: "color" },
  { id: "borderRadius", label: "Corner radius", kind: "number", unit: "px", min: 0, max: 40 },
  { id: "opacity", label: "Opacity", kind: "number", unit: "%", min: 20, max: 100 },
  { id: "blur", label: "Backdrop blur", kind: "number", unit: "px", min: 0, max: 40 },
  { id: "padding", label: "Inner spacing", kind: "number", unit: "px", min: 0, max: 40 },
  { id: "fontSize", label: "Text size", kind: "number", unit: "px", min: 9, max: 28 },
  { id: "gap", label: "Element spacing", kind: "number", unit: "px", min: 0, max: 30 }
];
const cssNames: Record<PropertyId, string> = {
  backgroundColor: "background-color", color: "color", borderColor: "border-color",
  borderRadius: "border-radius", opacity: "opacity", blur: "backdrop-filter",
  padding: "padding", fontSize: "font-size", gap: "gap"
};
function readProfile(): Profile {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Profile;
  } catch { return {}; }
}
function safeValue(property: PropertyId, raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (["backgroundColor", "color", "borderColor"].includes(property)) {
    return /^#[0-9a-f]{6}$/i.test(raw) ? raw : null;
  }
  const number = Number(raw);
  const config = properties.find(item => item.id === property);
  if (!config || !Number.isFinite(number) || number < (config.min ?? 0) || number > (config.max ?? 100)) return null;
  return String(number);
}
function buildCss(profile: Profile): string {
  return targets.map(target => {
    const values = profile[target.id];
    if (!values) return "";
    const declarations = properties.flatMap(property => {
      const value = values[property.id];
      if (value === undefined) return [];
      const safe = safeValue(property.id, value);
      if (safe === null) return [];
      if (property.id === "blur") return ["backdrop-filter:blur(" + safe + "px)", "-webkit-backdrop-filter:blur(" + safe + "px)"];
      return [cssNames[property.id] + ":" + (property.id === "opacity" ? String(Number(safe) / 100) : safe) + (property.unit === "px" ? "px" : "")];
    });
    return declarations.length ? target.selector + "{" + declarations.join(";") + "}" : "";
  }).filter(Boolean).join("\n");
}
export function VisualCSSInspector() {
  const [profile, setProfile] = useState<Profile>(readProfile);
  const [selected, setSelected] = useState<TargetId>("window");
  const [status, setStatus] = useState("Choose a supported element to inspect and customize.");
  const [refresh, setRefresh] = useState(0);
  const target = targets.find(item => item.id === selected) || targets[1];
  const values = profile[selected] || {};
  const matched = useMemo(() => document.querySelectorAll(target.selector).length, [target.selector, refresh]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
      let style = document.getElementById("webos-visual-css-profile") as HTMLStyleElement | null;
      const css = buildCss(profile);
      if (css) {
        if (!style) { style = document.createElement("style"); style.id = "webos-visual-css-profile"; document.head.appendChild(style); }
        style.textContent = css;
      } else style?.remove();
      window.dispatchEvent(new CustomEvent("webos:visual-css-changed"));
    } catch { setStatus("Could not save the style profile in this browser."); }
  }, [profile]);

  const update = (property: PropertyId, raw: string) => {
    const safe = safeValue(property, raw);
    if (safe === null) return;
    setProfile(current => ({ ...current, [selected]: { ...(current[selected] || {}), [property]: safe } }));
    setStatus("Style updated and saved locally.");
  };
  const resetTarget = () => {
    setProfile(current => { const next = { ...current }; delete next[selected]; return next; });
    setStatus("Selected element styles reset.");
  };
  const applyPreset = (preset: "soft" | "compact" | "contrast") => {
    const presetValues: Record<typeof preset, Profile> = {
      soft: { window: { borderRadius: "18", blur: "24", opacity: "94", borderColor: "#718096" }, titlebar: { padding: "14", fontSize: "13" }, taskbar: { blur: "20", opacity: "94" }, dock: { borderRadius: "20", padding: "10" } },
      compact: { window: { borderRadius: "9", blur: "12", opacity: "98" }, titlebar: { padding: "8", fontSize: "12" }, windowBody: { padding: "10", fontSize: "12" }, taskbar: { padding: "6", gap: "5" }, dock: { borderRadius: "12", padding: "6", gap: "6" } },
      contrast: { window: { backgroundColor: "#182433", color: "#ffffff", borderColor: "#a9c5df", opacity: "100" }, titlebar: { backgroundColor: "#263d55", color: "#ffffff" }, taskbar: { backgroundColor: "#101d2b", color: "#ffffff" }, dock: { backgroundColor: "#101d2b", borderColor: "#a9c5df" } }
    };
    setProfile(presetValues[preset]);
    setStatus("Preset applied. You can fine-tune individual elements below.");
  };
  const exportProfile = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ format: "webos-visual-css-profile", version: 1, values: profile }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = "webos-visual-style.json"; link.click(); URL.revokeObjectURL(url);
    setStatus("Style profile exported.");
  };
  const importProfile = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 128_000) throw new Error("Profile file is too large.");
      const data = JSON.parse(await file.text());
      if (data?.format !== "webos-visual-css-profile" || data?.version !== 1 || !data.values || typeof data.values !== "object") throw new Error("Unsupported style profile.");
      const next: Profile = {};
      for (const item of targets) {
        const candidate = data.values[item.id];
        if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) continue;
        const clean: Values = {};
        for (const property of properties) {
          const value = safeValue(property.id, candidate[property.id]);
          if (value !== null) clean[property.id] = value;
        }
        if (Object.keys(clean).length) next[item.id] = clean;
      }
      setProfile(next); setStatus("Style profile imported. Unsupported values were ignored.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Could not import that profile."); }
  };

  return <section className="wvc-card">
    <header className="wvc-heading"><div><h2>Visual CSS Inspector</h2><p>Inspect and style SparkOS surfaces with a controlled set of CSS properties.</p></div><span className="wvc-count">{matched} found</span></header>
    <div className="wvc-toolbar">
      <label>Element<select value={selected} onChange={event => setSelected(event.target.value as TargetId)}>{targets.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <div className="wvc-actions"><button type="button" onClick={() => setRefresh(value => value + 1)}>Refresh</button><button type="button" onClick={exportProfile}>Export</button><label className="wvc-import">Import<input type="file" accept="application/json,.json" onChange={event => { void importProfile(event.target.files?.[0]); event.currentTarget.value = ""; }}/></label></div>
    </div>
    <div className="wvc-selector"><code>{target.selector}</code><span>{matched ? "Live element detected" : "Not currently present — saved styles apply when it appears"}</span></div>
    <div className="wvc-properties">{properties.map(property => <label className="wvc-property" key={property.id}><span>{property.label}</span>{property.kind === "color" ? <input type="color" value={values[property.id] || "#ffffff"} onChange={event => update(property.id, event.target.value)}/> : <div className="wvc-number"><input type="range" min={property.min} max={property.max} step={property.step || 1} value={Number(values[property.id] ?? (property.id === "opacity" ? 100 : property.min))} onChange={event => update(property.id, event.target.value)}/><output>{values[property.id] ?? "Default"}{values[property.id] ? property.unit : ""}</output></div>}</label>)}</div>
    <div className="wvc-bottom"><div className="wvc-presets"><span>Presets</span><button type="button" onClick={() => applyPreset("soft")}>Soft glass</button><button type="button" onClick={() => applyPreset("compact")}>Compact</button><button type="button" onClick={() => applyPreset("contrast")}>High contrast</button></div><button type="button" className="wvc-reset" onClick={resetTarget}>Reset selected</button></div>
    <p className="wvc-status" role="status">{status}</p>
    <small className="wvc-note">Only listed SparkOS elements and validated values are editable. Changes are stored in this browser profile; no scripts or arbitrary selectors are accepted.</small>
  </section>;
}

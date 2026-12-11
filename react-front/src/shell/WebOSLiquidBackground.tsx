import { useEffect, useRef, useState } from "react";
import { readWallpaper } from "../settings/wallpaperStore";

type BackgroundState = { wallpaper: string; customWallpaper: string; ambient: string; reducedMotion: boolean };
const DEFAULTS: BackgroundState = { wallpaper: "aurora", customWallpaper: "", ambient: "aurora", reducedMotion: false };
const PRESETS: Record<string, string> = {
  aurora: "radial-gradient(ellipse at 18% 22%,#27c5bd 0%,transparent 43%),radial-gradient(ellipse at 78% 28%,#6655cf 0%,transparent 48%),linear-gradient(135deg,#071b31,#10152f 55%,#090f20)",
  midnight: "radial-gradient(ellipse at 50% 0%,#263c68 0%,transparent 55%),linear-gradient(145deg,#050914,#111827 65%,#070b17)",
  ember: "radial-gradient(ellipse at 15% 85%,#f97316 0%,transparent 42%),radial-gradient(ellipse at 85% 15%,#a21caf 0%,transparent 45%),linear-gradient(135deg,#210d18,#090c1b)",
  ocean: "radial-gradient(ellipse at 20% 20%,#0e7490 0%,transparent 48%),radial-gradient(ellipse at 85% 80%,#1d4ed8 0%,transparent 45%),linear-gradient(135deg,#041827,#07142b)",
  sakura: "radial-gradient(ellipse at 20% 15%,#f9a8d4 0%,transparent 42%),radial-gradient(ellipse at 85% 80%,#a78bfa 0%,transparent 48%),linear-gradient(135deg,#27152d,#111329)",
  forest: "radial-gradient(ellipse at 15% 25%,#4d7c0f 0%,transparent 42%),radial-gradient(ellipse at 85% 85%,#0f766e 0%,transparent 48%),linear-gradient(135deg,#071b19,#0b1722)",
  graphite: "radial-gradient(ellipse at 50% 0%,#64748b 0%,transparent 52%),linear-gradient(135deg,#111318,#252a32 55%,#090b0f)",
  sunset: "radial-gradient(ellipse at 50% 100%,#fb923c 0%,transparent 48%),radial-gradient(ellipse at 80% 10%,#db2777 0%,transparent 45%),linear-gradient(145deg,#28152b,#10152b)",
  desert: "radial-gradient(ellipse at 75% 80%,#d97706 0%,transparent 45%),linear-gradient(145deg,#3b251d,#9a6540 50%,#211b26)",
  alpine: "radial-gradient(ellipse at 50% 0%,#bae6fd 0%,transparent 38%),radial-gradient(ellipse at 20% 80%,#0e7490 0%,transparent 45%),linear-gradient(145deg,#0b1e36,#132b3a)",
  nebula: "radial-gradient(ellipse at 20% 30%,#7c3aed 0%,transparent 48%),radial-gradient(ellipse at 80% 65%,#db2777 0%,transparent 42%),linear-gradient(145deg,#09051b,#160e30)",
  coral: "radial-gradient(ellipse at 15% 20%,#fb7185 0%,transparent 42%),radial-gradient(ellipse at 80% 85%,#14b8a6 0%,transparent 48%),linear-gradient(145deg,#20152a,#0b1b28)",
  monochrome: "radial-gradient(ellipse at 50% 0%,#64748b 0%,transparent 50%),linear-gradient(145deg,#09090b,#27272a 55%,#09090b)",
  sunrise: "radial-gradient(ellipse at 50% 100%,#fbbf24 0%,transparent 42%),radial-gradient(ellipse at 75% 10%,#fb7185 0%,transparent 48%),linear-gradient(145deg,#21152d,#17223a)",
  prism: "conic-gradient(from 120deg at 50% 50%,#0e7490,#4f46e5,#a21caf,#be123c,#0e7490)",
  glass: "radial-gradient(ellipse at 25% 25%,#a5f3fc55 0%,transparent 42%),radial-gradient(ellipse at 75% 75%,#c4b5fd55 0%,transparent 45%),linear-gradient(145deg,#10263c,#14172b)"
};
function readState(): BackgroundState {
  try {
    return {
      wallpaper: localStorage.getItem("webos-wallpaper") || DEFAULTS.wallpaper,
      customWallpaper: localStorage.getItem("webos-custom-wallpaper") || "",
      ambient: localStorage.getItem("webos-ambient-animation") || DEFAULTS.ambient,
      reducedMotion: localStorage.getItem("webos-reduced-motion") === "true" || window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    };
  } catch { return DEFAULTS; }
}
export function WebOSLiquidBackground() {
  const [state, setState] = useState<BackgroundState>(readState);
  const [customImage, setCustomImage] = useState("");
  useEffect(() => {
    const update = () => setState(readState());
    window.addEventListener("webos:settings-changed", update);
    window.addEventListener("storage", update);
    return () => { window.removeEventListener("webos:settings-changed", update); window.removeEventListener("storage", update); };
  }, []);
  useEffect(() => {
    let cancelled = false, objectUrl = "";
    const load = async () => {
      if (state.customWallpaper.startsWith("data:image/")) { setCustomImage(state.customWallpaper); return; }
      if (state.customWallpaper !== "indexeddb:active") { setCustomImage(""); return; }
      try {
        const blob = await readWallpaper();
        if (!cancelled && blob) { objectUrl = URL.createObjectURL(blob); setCustomImage(objectUrl); }
        else if (!cancelled) setCustomImage("");
      } catch { if (!cancelled) setCustomImage(""); }
    };
    void load();
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [state.customWallpaper]);
  const image = customImage
    ? `linear-gradient(135deg,rgba(4,10,20,.12),rgba(4,10,20,.28)),url("${customImage.replace(/["\\\\\\n\\r]/g, "")}")`
    : PRESETS[state.wallpaper] || PRESETS.aurora;
  const animated = !state.reducedMotion && state.ambient !== "none";
  const lastImage = useRef(image);
  const [previousImage, setPreviousImage] = useState("");
  useEffect(() => {
    if (lastImage.current === image) return;
    setPreviousImage(lastImage.current);
    lastImage.current = image;
    const timer = window.setTimeout(() => setPreviousImage(""), 720);
    return () => window.clearTimeout(timer);
  }, [image]);
  return <div aria-hidden="true" className="webos-dynamic-background" data-animation={animated ? state.ambient : "none"} data-custom-wallpaper={customImage ? "true" : "false"}>
    {previousImage && <div className="webos-background-image is-leaving" style={{ backgroundImage: previousImage }} />}
    <div className="webos-background-image is-entering" style={{ backgroundImage: image }} />
    {animated && <div className={"webos-background-motion webos-background-motion--" + state.ambient} />}
    {animated && <div className="webos-background-glow" />}
  </div>;
}

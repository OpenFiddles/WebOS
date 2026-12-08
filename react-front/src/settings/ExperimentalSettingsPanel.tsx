import { useExperimentalSettings } from "./ExperimentalSettingsContext";
import { Download, Droplets, Gauge, HardDriveDownload, MousePointer2, ShieldCheck, Sparkles, WifiOff } from "lucide-react";

export function ExperimentalSettingsPanel() {
  const { settings, updateSettings, resetSettings } = useExperimentalSettings();
  return (
    <section className="max-w-3xl">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Experimental Labs</h1>
            <span className="rounded-full border border-fuchsia-300/30 bg-fuchsia-300/10 px-2 py-1 text-[9px] font-black tracking-[.16em] text-fuchsia-200 shadow-[0_0_18px_rgba(217,70,239,.16)]">EXPERIMENTAL</span>
          </div>
          <p className="max-w-2xl text-xs leading-6 text-slate-400">Explore experimental systems and recovery tools before they become part of the standard SparkOS experience.</p>
        </div>
        <button type="button" onClick={resetSettings} className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-[11px] font-semibold text-slate-200 hover:bg-white/10">Reset lab settings</button>
      </div>

      <article className="mb-5 overflow-hidden rounded-2xl border border-sky-200/20 bg-gradient-to-br from-sky-300/[.10] via-white/[.04] to-transparent shadow-[0_18px_50px_rgba(0,0,0,.18)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-sky-200/20 bg-sky-200/10 text-sky-100"><HardDriveDownload size={23} strokeWidth={1.8}/></span>
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-white"><Sparkles size={14} className="text-sky-200"/>Portable Desktop Recovery</h2>
              <p className="mt-1 text-[10px] leading-5 text-slate-400">Generate a self-contained HTML recovery copy of the latest packaged SparkOS desktop.</p>
            </div>
          </div>
          <span className="rounded-full border border-amber-200/20 bg-amber-200/[.08] px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-amber-100">Experimental</span>
        </div>
        <div className="grid gap-3 p-4">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="flex items-start gap-2 rounded-xl border border-white/10 bg-black/10 p-3">
              <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-300"/>
              <div><strong className="block text-[11px] text-slate-100">Independent of service-worker cache</strong><span className="mt-1 block text-[10px] leading-5 text-slate-400">The downloaded HTML contains its desktop bundle and local assets.</span></div>
            </div>
            <div className="flex items-start gap-2 rounded-xl border border-white/10 bg-black/10 p-3">
              <WifiOff size={16} className="mt-0.5 shrink-0 text-sky-200"/>
              <div><strong className="block text-[11px] text-slate-100">Offline-first recovery</strong><span className="mt-1 block text-[10px] leading-5 text-slate-400">Cloud accounts, remote services, and Linux guest images still need their respective online resources.</span></div>
            </div>
          </div>
          <a href="/api/portable/export" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-sky-200/30 bg-sky-300/15 px-4 py-3 text-xs font-bold text-sky-50 transition hover:bg-sky-300/25 focus:outline-none focus:ring-2 focus:ring-sky-200/70">
            <Download size={16}/>Download SparkOS Portable HTML
          </a>
          <p className="text-[10px] leading-5 text-slate-400">The download is assembled from the latest successful deployment build. Keep the file somewhere safe, such as a USB drive. Browser support for local-file storage varies.</p>
        </div>
      </article>

      <div className="overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-white/[.09] to-white/[.025] shadow-[0_18px_50px_rgba(0,0,0,.2)]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 p-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-cyan-200/20 bg-cyan-200/10 text-cyan-100"><Droplets size={23} strokeWidth={1.8}/></span>
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-white"><Sparkles size={14} className="text-cyan-200"/>Liquid Glass &amp; Morphing UI</h2>
              <p className="mt-1 text-[10px] leading-5 text-slate-400">Spring-driven surfaces, optical membrane filters, and magnetic pointer effects.</p>
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-3 text-xs font-semibold text-slate-200">
            <span>{settings.enabled ? "Enabled" : "Disabled"}</span>
            <input aria-label="Enable Liquid Glass and Morphing UI" type="checkbox" checked={settings.enabled}
              onChange={(event) => updateSettings({ enabled: event.target.checked })} className="h-5 w-5 accent-cyan-300"/>
          </label>
        </div>
        <div className="grid gap-5 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <label htmlFor="webos-liquid-viscosity" className="flex items-center gap-2 text-xs font-bold text-slate-100"><Gauge size={14}/>Viscosity / Morph Intensity</label>
              <p className="mt-1 text-[10px] text-slate-400">Controls membrane blur, edge tension, and magnetic pull distance.</p>
            </div>
            <output htmlFor="webos-liquid-viscosity" className="min-w-12 rounded-lg border border-white/10 bg-black/20 px-2 py-1 text-center font-mono text-xs text-cyan-100">{settings.viscosity}%</output>
          </div>
          <input id="webos-liquid-viscosity" type="range" min={0} max={100} step={1} value={settings.viscosity}
            disabled={!settings.enabled} onChange={(event) => updateSettings({ viscosity: Number(event.target.value) })}
            className="w-full cursor-pointer accent-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"/>
          <div className="flex justify-between text-[9px] font-semibold uppercase tracking-wider text-slate-500"><span>Silk · 0%</span><span>Mercury · 100%</span></div>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-black/10 p-3">
            <div>
              <h3 className="flex items-center gap-2 text-xs font-bold text-slate-100"><MousePointer2 size={14}/>Magnetic Cursor Droplet</h3>
              <p className="mt-1 max-w-lg text-[10px] leading-5 text-slate-400">A spring-lagged glass orb follows the pointer and stretches toward nearby dock icons or marked glass targets.</p>
            </div>
            <input aria-label="Enable magnetic cursor droplet" type="checkbox" checked={settings.magneticDroplet}
              disabled={!settings.enabled} onChange={(event) => updateSettings({ magneticDroplet: event.target.checked })}
              className="h-5 w-5 accent-cyan-300 disabled:opacity-40"/>
          </div>
          <p className="rounded-lg border border-amber-200/15 bg-amber-200/[.06] p-3 text-[10px] leading-5 text-amber-100/80">GPU note: SVG blur, backdrop filtering, displacement maps, and animated transforms can increase GPU usage and battery consumption. Effects are disabled immediately when the master toggle is off. Use Subtle motion or turn the lab off on lower-powered devices.</p>
        </div>
      </div>
    </section>
  );
}

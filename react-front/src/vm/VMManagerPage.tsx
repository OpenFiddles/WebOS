import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import { Activity, ArrowLeft, Cpu, HardDrive, MemoryStick, Plus, Power, RefreshCw, Server, TerminalSquare, Trash2 } from "lucide-react";
import { installAppRuntime } from "../runtime/AppRuntime";
import { launchUnkernel } from "../runtime/UnkernelApp";
import { WindowRuntime } from "../shell/WindowRuntime";
import "./VMManagerPage.css";

type VMRecord = { id: string; name: string; memoryMiB: number; cpus: number; createdAt: number };
type VMStatus = { state: string; running: boolean };
type VMRuntimeHandle = { start: () => void; shutdown: () => Promise<void>; restart: () => Promise<void>; isRunning: () => boolean; getStats: () => unknown };
const STORAGE_KEY = "sparkos-vm-instances-v1";
const CONFIG_PREFIX = "sparkos-vm-config-";
declare global { interface Window { WebOSUnkernelRuntimes?: Map<string, VMRuntimeHandle> } }
function readVMs(): VMRecord[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is VMRecord => !!item && typeof item.id === "string" && typeof item.name === "string" && Number.isFinite(item.memoryMiB) && Number.isFinite(item.cpus));
  } catch { return []; }
}
function saveVMs(vms: VMRecord[]) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(vms)); } catch { /* Browser storage may be unavailable. */ } }
function appId(vm: VMRecord) { return "sparkos-vm-" + vm.id; }
function registerVMApp(vm: VMRecord) {
  const registry = window.WebOSAppRegistry;
  if (!registry || registry.all().some(app => app.id === appId(vm))) return;
  registry.register({
    id: appId(vm), name: vm.name, description: "Independent Unkernel Debian 13 guest", icon: "terminal",
    handler: () => launchUnkernel(
      (title, content) => window.createWindow?.(title, content) || null,
      { instanceId: vm.id, configKey: CONFIG_PREFIX + vm.id, persistentDisk: false, name: vm.name + " · Debian 13" }
    )
  });
}
export function VMManagerPage() {
  const [vms, setVMs] = useState<VMRecord[]>(readVMs);
  const [statuses, setStatuses] = useState<Record<string, VMStatus>>({});
  const [name, setName] = useState("");
  const [memoryMiB, setMemoryMiB] = useState(768);
  const [cpus, setCpus] = useState(1);
  const [notice, setNotice] = useState("VMs run locally in your browser. Start only what your device can comfortably handle.");
  const isolated = window.crossOriginIsolated === true && typeof SharedArrayBuffer !== "undefined";
  const running = useMemo(() => vms.filter(vm => statuses[vm.id]?.running).length, [vms, statuses]);
  const allocated = useMemo(() => vms.filter(vm => statuses[vm.id]?.running).reduce((sum, vm) => sum + vm.memoryMiB, 0), [vms, statuses]);

  useEffect(() => {
    document.body.dataset.webosMode = "desktop";
    document.body.dataset.webosFormFactor = window.innerWidth <= 700 ? "phone" : "desktop";
    installAppRuntime();
    vms.forEach(registerVMApp);
    const onState = (event: Event) => {
      const detail = (event as CustomEvent<{id:string;state:string;running:boolean}>).detail;
      if (!detail?.id) return;
      setStatuses(current => ({ ...current, [detail.id]: { state: detail.state, running: detail.running } }));
    };
    window.addEventListener("webos:vm-state", onState);
    return () => window.removeEventListener("webos:vm-state", onState);
  }, []);

  useEffect(() => { vms.forEach(registerVMApp); saveVMs(vms); }, [vms]);

  const createVM = (event: FormEvent) => {
    event.preventDefault();
    if (vms.length >= 16) { setNotice("This browser session is limited to 16 saved VM profiles."); return; }
    const id = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : "vm-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const record: VMRecord = { id, name: name.trim().slice(0, 36) || "SparkOS VM " + (vms.length + 1), memoryMiB, cpus, createdAt: Date.now() };
    const config = { cpus, memoryMiB, network: true, worker: true, jit: true, wispServers: "wss://flareos-wisp-relay.openfiddles.workers.dev/wisp/" };
    try { localStorage.setItem(CONFIG_PREFIX + id, JSON.stringify(config)); } catch { setNotice("Could not save this VM profile in browser storage."); return; }
    setVMs(current => [...current, record]);
    setName("");
    setNotice(record.name + " was created. Start it when you're ready.");
  };

  const openVM = (vm: VMRecord) => {
    registerVMApp(vm);
    const runtime = window.WebOSUnkernelRuntimes?.get(vm.id);
    if (runtime) {
      if (!runtime.isRunning()) runtime.start();
      const existing = document.querySelector<HTMLElement>("#window-workspace .window-shell[data-webos-app-id='" + appId(vm) + "']");
      if (existing) window.focusWindow?.(existing);
      return;
    }
    window.WebOSAppRegistry?.launch(appId(vm));
  };
  const stopVM = async (vm: VMRecord) => {
    const runtime = window.WebOSUnkernelRuntimes?.get(vm.id);
    if (!runtime) return;
    await runtime.shutdown();
    setNotice(vm.name + " has shut down.");
  };
  const restartVM = async (vm: VMRecord) => {
    const runtime = window.WebOSUnkernelRuntimes?.get(vm.id);
    if (!runtime) { openVM(vm); return; }
    await runtime.restart();
    setNotice(vm.name + " restarted.");
  };
  const deleteVM = async (vm: VMRecord) => {
    const runtime = window.WebOSUnkernelRuntimes?.get(vm.id);
    if (runtime) await runtime.shutdown();
    window.WebOSAppRegistry?.unregister(appId(vm));
    try { localStorage.removeItem(CONFIG_PREFIX + vm.id); } catch { /* Ignore storage cleanup errors. */ }
    setVMs(current => current.filter(item => item.id !== vm.id));
    setStatuses(current => { const next = { ...current }; delete next[vm.id]; return next; });
    setNotice(vm.name + " was removed.");
  };

  return <main className="vm-manager-page">
    <header className="vm-topbar">
      <a className="vm-back" href="/" aria-label="Return to SparkOS desktop"><ArrowLeft size={17}/> <span>SparkOS</span></a>
      <div className="vm-topbar-label"><span className="vm-brand-mark"><SparkleMark/></span><span>Virtual Machines</span></div>
      <span className="vm-local-pill"><span/> LOCAL RUNTIME</span>
    </header>
    <div className="vm-page-content">
      <section className="vm-hero">
        <div><p className="vm-eyebrow">SPARKOS · EXPERIMENTAL LABS</p><h1>Your virtual workspace.</h1><p>Launch independent Debian 13 guests, open their terminals in separate windows, and manage each machine from one place.</p></div>
        <div className="vm-hero-art"><div className="vm-orbit vm-orbit-one"/><div className="vm-orbit vm-orbit-two"/><div className="vm-hero-core"><Server size={34}/></div><span className="vm-orbit-dot dot-one"/><span className="vm-orbit-dot dot-two"/><span className="vm-orbit-dot dot-three"/></div>
      </section>
      <section className="vm-metrics" aria-label="Virtual machine statistics">
        <article><span><Server size={16}/></span><strong>{vms.length}</strong><small>Saved machines</small></article>
        <article><span><Activity size={16}/></span><strong>{running}</strong><small>Running now</small></article>
        <article><span><MemoryStick size={16}/></span><strong>{allocated >= 1024 ? (allocated / 1024).toFixed(1) + " GB" : allocated + " MB"}</strong><small>Allocated guest RAM</small></article>
      </section>
      <section className="vm-create-panel">
        <div className="vm-section-heading"><div><p className="vm-eyebrow">NEW INSTANCE</p><h2>Create a virtual machine</h2></div><span className="vm-experimental-tag">Experimental</span></div>
        <form className="vm-create-form" onSubmit={createVM}>
          <label>Machine name<input value={name} onChange={event=>setName(event.target.value)} placeholder="e.g. Debian Dev Box" maxLength={36}/></label>
          <label>Memory<select value={memoryMiB} onChange={event=>setMemoryMiB(Number(event.target.value))}><option value={512}>512 MiB</option><option value={768}>768 MiB</option><option value={1024}>1 GiB</option><option value={1536}>1.5 GiB</option><option value={2048}>2 GiB</option></select></label>
          <label>CPU cores<select value={cpus} onChange={event=>setCpus(Number(event.target.value))}><option value={1}>1 core</option><option value={2} disabled={!isolated}>2 cores{!isolated?" · unavailable":""}</option><option value={4} disabled={!isolated}>4 cores{!isolated?" · unavailable":""}</option></select></label>
          <button className="vm-create-button" type="submit"><Plus size={17}/> Create VM</button>
        </form>
        <p className="vm-create-hint">Multi-core guests require cross-origin isolation. Each VM gets its own worker when supported.</p>
      </section>
      <section className="vm-list-section">
        <div className="vm-section-heading"><div><p className="vm-eyebrow">INSTANCE MANAGER</p><h2>Your machines <span>{vms.length}</span></h2></div><span className="vm-list-caption">Debian GNU/Linux 13</span></div>
        <div className="vm-card-grid">
          {vms.map((vm,index)=>{
            const status=statuses[vm.id] || {state:"Stopped",running:false};
            return <article className="vm-card" key={vm.id} style={{"--vm-index":index} as CSSProperties}>
              <div className="vm-card-head"><span className="vm-machine-icon"><TerminalSquare size={21}/></span><span className={"vm-state "+(status.running?"is-running":"")}>{status.running?"RUNNING":status.state.toUpperCase()}</span></div>
              <h3>{vm.name}</h3><p className="vm-card-subtitle">Debian 13 · Unkernel runtime</p>
              <div className="vm-specs"><span><Cpu size={14}/>{vm.cpus} CPU</span><span><MemoryStick size={14}/>{vm.memoryMiB} MiB RAM</span><span><HardDrive size={14}/>Temporary disk</span></div>
              <p className="vm-card-status">{status.state}</p>
              <div className="vm-card-actions">
                <button className="vm-primary-action" onClick={()=>openVM(vm)}><TerminalSquare size={15}/>{status.running?"Open console":"Start VM"}</button>
                <button title="Restart VM" aria-label={"Restart "+vm.name} onClick={()=>void restartVM(vm)}><RefreshCw size={15}/></button>
                <button title="Shut down VM" aria-label={"Shut down "+vm.name} disabled={!status.running} onClick={()=>void stopVM(vm)}><Power size={15}/></button>
                <button title="Remove VM" aria-label={"Remove "+vm.name} onClick={()=>void deleteVM(vm)}><Trash2 size={15}/></button>
              </div>
            </article>;
          })}
          {!vms.length&&<div className="vm-empty-state"><div><Server size={27}/></div><h3>No virtual machines yet</h3><p>Create your first Debian guest above. Each instance gets its own terminal and runtime.</p></div>}
        </div>
      </section>
      <aside className="vm-notice"><HardDrive size={17}/><p><strong>Storage note:</strong> VM profiles and settings are saved in this browser. Guest filesystems are currently temporary and reset after shutdown; the existing Unkernel app keeps its current storage behavior.</p></aside>
      <p className="vm-live-notice" role="status" aria-live="polite">{notice}</p>
    </div>
    <div id="window-workspace" className="vm-console-workspace" aria-label="Virtual machine consoles"/>
    <WindowRuntime/>
  </main>;
}
function SparkleMark(){return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5 14.4 9.6 22.5 12l-8.1 2.4L12 22.5l-2.4-8.1L1.5 12l8.1-2.4L12 1.5Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/></svg>}

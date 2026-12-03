import { useState } from "react";
import {
  AppWindowIcon, BellIcon, CalendarIcon, FilesIcon, LinuxIcon, NetworkIcon,
  NotesIcon, PaintIcon, SearchIcon, SettingsIcon, TerminalIcon,
} from "@webos/icons";

const shortcuts = [
  { id: "files", label: "Files", Icon: FilesIcon },
  { id: "terminal", label: "Terminal", Icon: TerminalIcon },
  { id: "linux", label: "Unkernel Linux", Icon: LinuxIcon },
  { id: "notes", label: "Notes", Icon: NotesIcon },
  { id: "calendar", label: "Calendar", Icon: CalendarIcon },
  { id: "paint", label: "Paint", Icon: PaintIcon },
  { id: "settings", label: "Settings", Icon: SettingsIcon },
];

export function Desktop() {
  const [openApp, setOpenApp] = useState<string | null>(null);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [query, setQuery] = useState("");
  const visible = shortcuts.filter(item => item.label.toLowerCase().includes(query.toLowerCase()));

  return <main className="webos-desktop">
    <header className="system-bar">
      <button className="brand-button" onClick={() => setLauncherOpen(value => !value)} aria-expanded={launcherOpen}>
        <AppWindowIcon size={17} /> <strong>WebOS</strong>
      </button>
      <div className="system-status"><NetworkIcon size={15} /><span>Platform preview</span><BellIcon size={16} /></div>
    </header>

    <section className="desktop-area" aria-label="WebOS desktop">
      <div className="desktop-copy">
        <span className="eyebrow">OPENFIDDLES · NEXT-GENERATION RUNTIME</span>
        <h1>A literal OS<br />in the browser.</h1>
        <p>React desktop foundation. Existing WebOS services and Unkernel integration remain separate during migration.</p>
      </div>
      <div className="desktop-shortcuts">
        {shortcuts.map(({id,label,Icon}) => <button className="desktop-shortcut" key={id} onClick={() => setOpenApp(label)}>
          <span className="shortcut-icon"><Icon size={25} /></span><span>{label}</span>
        </button>)}
      </div>
    </section>

    {launcherOpen && <section className="launcher-panel" aria-label="Application launcher">
      <div className="launcher-heading"><div><span className="eyebrow">WEBOS APPLICATIONS</span><h2>Launcher</h2></div><button className="icon-button" onClick={() => setLauncherOpen(false)} aria-label="Close launcher">×</button></div>
      <label className="launcher-search"><SearchIcon size={17}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search applications..." /></label>
      <div className="launcher-grid">{visible.map(({id,label,Icon}) => <button key={id} onClick={() => {setOpenApp(label);setLauncherOpen(false);}}><Icon size={23}/><span>{label}</span></button>)}</div>
    </section>}

    {openApp && <section className="app-window" role="dialog" aria-modal="false" aria-label={openApp}>
      <header><strong>{openApp}</strong><button onClick={() => setOpenApp(null)} aria-label="Close window">×</button></header>
      <div className="app-window-content">
        <span className="window-icon"><AppWindowIcon size={30}/></span>
        <h2>{openApp}</h2>
        <p>This application is part of the React migration shell. Its existing WebOS implementation remains available in the legacy runtime while its React module is migrated.</p>
      </div>
    </section>}

    <nav className="dock" aria-label="Pinned applications">
      {[FilesIcon,TerminalIcon,NotesIcon,SettingsIcon].map((Icon,index) => <button key={index} onClick={() => setOpenApp(["Files","Terminal","Notes","Settings"][index])} aria-label={["Files","Terminal","Notes","Settings"][index]}><Icon size={21}/></button>)}
    </nav>
    <footer className="desktop-footer"><span>WebOS React migration preview</span><span>With real Linux · Unkernel remains independent</span></footer>
  </main>;
}

import type { MouseEvent } from "react";
import { Accessibility, AppWindow, Cloud, Code2, Files, Settings2, Sparkles, Terminal } from "lucide-react";
import "./MigrationGuideApp.css";
const sections=[
 {icon:AppWindow,title:"Your desktop",body:"Use the launcher, dock, taskbar, draggable windows, workspaces, and desktop shortcuts to move between apps."},
 {icon:Files,title:"Files and storage",body:"File Explorer manages SparkOS browser storage. Data lives within browser storage boundaries; it is not unrestricted access to your computer's files."},
 {icon:Settings2,title:"Settings and personalization",body:"Choose appearance options, wallpapers, ambient animation, motion preferences, desktop layout, accessibility, and supported session controls."},
 {icon:AppWindow,title:"Built-in apps",body:"Explore Notes, Calendar, Paint, Chapple, Calculator, App Creator, App Manager, WASM Lab, and the system utilities."},
 {icon:Terminal,title:"Unkernel Linux",body:"Unkernel is a separate Linux environment integration. Its filesystem bridge is optional and distinct from the SparkOS browser filesystem."},
 {icon:Code2,title:"App development",body:"The app runtime supports registered apps, permission requests, scoped app storage, filesystem operations, notifications, and selected browser APIs."},
 {icon:Cloud,title:"Accounts and cloud",body:"Sign-in and cloud-backed features depend on account configuration, connectivity, and enabled services. Local features can still be available without cloud services."},
 {icon:Sparkles,title:"Experimental features",body:"Liquid Glass and optical effects are experimental. Browser and device support can affect performance and appearance."}
];
export function MigrationGuideApp(){
 const close=(event:MouseEvent<HTMLButtonElement>)=>{const shell=(event.currentTarget as HTMLElement).closest(".window-shell");shell?.querySelector<HTMLButtonElement>(".win-btn.close")?.click();};
 return <div className="migration-guide-app"><div className="migration-guide-hero"><span>THE MIGRATION IS COMPLETE</span><h1>Welcome to the new SparkOS.</h1><p>The desktop has moved to a React + TypeScript foundation. Here’s where everything lives and what the platform can do today.</p><div className="migration-guide-actions"><a href="/page/dev.api.html" target="_blank" rel="noreferrer">Developer API ↗</a><a href="/page/what_is.html" target="_blank" rel="noreferrer">Full platform overview ↗</a></div></div><div className="migration-guide-grid">{sections.map(item=><article key={item.title}><span><item.icon size={19} strokeWidth={1.8}/></span><div><h2>{item.title}</h2><p>{item.body}</p></div></article>)}</div><div className="migration-guide-bottom"><div><strong>What’s next?</strong><p>More complete app workflows, deeper accessibility testing, stronger cloud sync, and a more capable developer platform.</p></div><button type="button" onClick={close}>Enter SparkOS <span>→</span></button></div><p className="migration-guide-note">This is a one-time onboarding guide. You can reopen it later from the desktop sidebar.</p></div>;
}

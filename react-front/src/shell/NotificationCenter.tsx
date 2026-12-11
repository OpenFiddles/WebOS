import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, Trash2, X } from "lucide-react";
import "./NotificationCenter.css";

type NotificationLevel = "info" | "success" | "warning" | "critical";
type Notice = {
  id: string; title: string; message: string; source: string; icon: string;
  level: NotificationLevel; createdAt: number; read: boolean;
  actionLabel?: string; onAction?: () => void;
};
type NotificationDetail = {
  title?: string; message?: string;
  options?: Record<string, unknown>;
  actionLabel?: string; onAction?: () => void;
  source?: string; icon?: string; level?: string; duration?: number;
};
const profile = () => (localStorage.getItem("webos-current-user") || "default").replace(/[^a-z0-9_-]/gi, "") || "default";
const storageKey = () => "webos-notification-history:" + profile();
function readHistory(): Notice[] {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey()) || "[]");
    return Array.isArray(value) ? value.filter(item => item && typeof item.id === "string").slice(0, 80) : [];
  } catch { return []; }
}
const makeId = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);

export function NotificationCenter() {
  const [items, setItems] = useState<Notice[]>(readHistory);
  const [open, setOpen] = useState(false);
  const [toasts, setToasts] = useState<Notice[]>([]);
  const unread = items.filter(item => !item.read).length;
  const persist = useCallback((next: Notice[]) => {
    setItems(next);
    try { localStorage.setItem(storageKey(), JSON.stringify(next.slice(0, 80).map(({ onAction, ...item }) => item))); } catch { /* Private mode or storage quota. */ }
  }, []);

  useEffect(() => {
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<NotificationDetail>).detail || {};
      const options = detail.options || {};
      const level = (detail.level || options.level || "info") as NotificationLevel;
      const item: Notice = {
        id: makeId(), title: String(detail.title || "SparkOS"), message: String(detail.message || ""),
        source: String(detail.source || options.source || "SparkOS"),
        icon: String(detail.icon || options.icon || "bell"),
        level: ["info", "success", "warning", "critical"].includes(level) ? level : "info",
        createdAt: Date.now(), read: false,
        actionLabel: typeof (detail.actionLabel || options.actionLabel) === "string" ? String(detail.actionLabel || options.actionLabel) : undefined,
        onAction: typeof (detail.onAction || options.onAction) === "function" ? (detail.onAction || options.onAction) as () => void : undefined
      };
      setItems(current => {
        const next = [item, ...current].slice(0, 80);
        try { localStorage.setItem(storageKey(), JSON.stringify(next.map(({ onAction, ...entry }) => entry))); } catch { /* Storage unavailable. */ }
        return next;
      });
      if (options.toast !== false) {
        setToasts(current => [item, ...current].slice(0, 4));
        window.setTimeout(() => setToasts(current => current.filter(entry => entry.id !== item.id)), Math.max(1800, Math.min(15000, Number(options.duration) || 5200)));
      }
    };
    window.addEventListener("webos:notification", receive);
    return () => window.removeEventListener("webos:notification", receive);
  }, []);

  const dismiss = (id: string) => persist(items.filter(item => item.id !== id));
  const markRead = () => persist(items.map(item => ({ ...item, read: true })));
  const clear = () => persist([]);
  const runAction = (item: Notice) => {
    try { item.onAction?.(); } finally { dismiss(item.id); setToasts(current => current.filter(entry => entry.id !== item.id)); }
  };

  return <>
    <button className="StatusButton webos-notification-toggle" id="notification-toggle" type="button"
      aria-label={unread ? unread + " unread notifications" : "Notifications"} aria-expanded={open}
      aria-haspopup="dialog" title="Notification center" onClick={() => { setOpen(value => !value); if (!open) markRead(); }}>
      ♢{unread > 0 && <span className="webos-notification-count">{unread > 99 ? "99+" : unread}</span>}
    </button>
    {open && <aside className="webos-notification-center" role="dialog" aria-label="Notification center">
      <header><div><strong>Notification Center</strong><small>{items.length} recent notifications</small></div>
        <div><button type="button" onClick={markRead}><CheckCheck size={13}/>Mark all read</button><button type="button" onClick={clear}><Trash2 size={13}/>Clear all</button><button type="button" aria-label="Close notifications" onClick={() => setOpen(false)}><X size={16}/></button></div>
      </header>
      <div className="webos-notification-list">
        {!items.length && <p className="webos-notification-empty">You're all caught up.</p>}
        {items.map(item => <article className={"webos-notification-item " + item.level + (item.read ? " read" : "")} key={item.id}>
          <span className="webos-notification-icon">{item.icon==="bell"?<Bell size={16}/>:item.icon}</span>
          <div className="webos-notification-copy"><small>{item.source} · {new Date(item.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small><strong>{item.title}</strong><p>{item.message}</p>
            {item.actionLabel && <button type="button" className="webos-notification-action" onClick={() => runAction(item)}>{item.actionLabel}</button>}
          </div>
          <button type="button" className="webos-notification-dismiss" aria-label="Dismiss notification" onClick={() => dismiss(item.id)}><X size={14}/></button>
        </article>)}
      </div>
    </aside>}
    <div className="webos-toast-stack" aria-live="polite" aria-relevant="additions">
      {toasts.map(item => <article className={"webos-toast-card " + item.level} key={item.id} role="status">
        <span>{item.icon==="bell"?<Bell size={16}/>:item.icon}</span><div><strong>{item.title}</strong><p>{item.message}</p>{item.actionLabel && <button type="button" className="webos-toast-action" onClick={() => runAction(item)}>{item.actionLabel}</button>}</div>
        <button type="button" aria-label="Dismiss toast" onClick={event => { event.stopPropagation(); setToasts(current => current.filter(entry => entry.id !== item.id)); }}><X size={14}/></button>
      </article>)}
    </div>
  </>;
}

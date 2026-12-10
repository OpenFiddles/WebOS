import { FormEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { createClient, SupabaseClient, User } from "@supabase/supabase-js";
import "./ChappleApp.css";

type Message = { id: string; sender_id: string; content: string; created_at: string };
type CloudConfig = { configured?: boolean; url?: string; anonKey?: string; message?: string };
type BroadcastPayload = { new?: Message; record?: Message; data?: { record?: Message; new?: Message } };

function displayName(user: User | null, own = false) {
  if (!user) return "Guest";
  const metadata = user.user_metadata || {};
  const candidate = metadata.display_name || metadata.full_name || metadata.name;
  if (typeof candidate === "string" && candidate.trim()) return candidate.trim().slice(0, 32);
  return own ? "You" : "Guest " + user.id.slice(0, 6);
}

function mergeMessages(current: Message[], incoming: Message[]) {
  const byId = new Map(current.map(message => [message.id, message]));
  incoming.forEach(message => { if (message?.id) byId.set(message.id, message); });
  return [...byId.values()].sort((a, b) => {
    const time = a.created_at.localeCompare(b.created_at);
    return time || a.id.localeCompare(b.id);
  }).slice(-200);
}

export function ChappleApp() {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("Connecting to Chapple…");
  const [connected, setConnected] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    let activeClient: SupabaseClient | null = null;
    let channel: ReturnType<SupabaseClient["channel"]> | null = null;

    const start = async () => {
      try {
        const response = await fetch("/api/cloud/config", { cache: "no-store" });
        if (!response.ok) throw new Error("Could not load SparkOS account configuration.");
        const config = await response.json() as CloudConfig;
        if (!config.configured || !config.url || !config.anonKey) {
          throw new Error(config.message || "SparkOS cloud services are not configured.");
        }

        activeClient = createClient(config.url, config.anonKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        });
        const { data: sessionData, error: sessionError } = await activeClient.auth.getSession();
        if (sessionError) throw sessionError;
        let activeUser = sessionData.session?.user || null;

        if (!activeUser) {
          const { data, error: anonymousError } = await activeClient.auth.signInAnonymously();
          if (anonymousError) throw anonymousError;
          activeUser = data.user || data.session?.user || null;
        }
        if (!activeUser) throw new Error("No signed-in session is available.");
        if (!alive) return;

        setClient(activeClient);
        setUser(activeUser);
        await activeClient.realtime.setAuth();

        channel = activeClient.channel("chapple:global", { config: { private: true } })
          .on("broadcast", { event: "INSERT" }, (event: { payload: BroadcastPayload }) => {
            const payload = event.payload || {};
            const message = payload.new || payload.record || payload.data?.new || payload.data?.record;
            if (message?.id && alive) {
              setMessages(current => mergeMessages(current, [message]));
            }
          });

        const { error: subscribeError } = await new Promise<{ error: Error | null }>(resolve => {
          let settled = false;
          const finish = (error: Error | null) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(subscriptionTimer);
            resolve({ error });
          };
          const subscriptionTimer = window.setTimeout(
            () => finish(new Error("Chapple Realtime connection timed out. Check the Supabase private-channel policy.")),
            12000
          );
          channel!.subscribe((state, err) => {
            if (state === "SUBSCRIBED") finish(null);
            else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
              finish(err || new Error("Realtime connection failed: " + state));
            }
          });
        });
        if (subscribeError) throw subscribeError;
        if (!alive) return;
        setConnected(true);
        setStatus("Connected to global chat");

        const { data, error: historyError } = await activeClient
          .from("chapple_global_messages")
          .select("id,sender_id,content,created_at")
          .order("created_at", { ascending: false })
          .limit(50);
        if (historyError) throw historyError;
        if (alive) setMessages(current => mergeMessages(current, [...(data || [])].reverse() as Message[]));
      } catch (cause) {
        if (alive) {
          setConnected(false);
          setStatus("Not connected");
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      }
    };

    void start();
    return () => {
      alive = false;
      setConnected(false);
      if (channel && activeClient) void activeClient.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const node = listRef.current;
    if (!node) return;
    const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 140;
    if (nearBottom) bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  const send = useCallback(async (event?: FormEvent) => {
    event?.preventDefault();
    const content = draft.trim();
    if (!content || !client || !user || sending) return;
    setSending(true);
    setError("");
    try {
      const { data, error: sendError } = await client
        .from("chapple_global_messages")
        .insert({ sender_id: user.id, content })
        .select("id,sender_id,content,created_at")
        .single();
      if (sendError) throw sendError;
      if (data) setMessages(current => mergeMessages(current, [data as Message]));
      setDraft("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Message could not be sent.");
    } finally {
      setSending(false);
    }
  }, [client, draft, sending, user]);

  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  };

  return <section className="chapple-app" aria-label="Chapple global chat">
    <header className="chapple-header">
      <div className="chapple-brand"><span className="chapple-mark">✳</span><div><h2>Chapple</h2><p>Global chat</p></div></div>
      <div className="chapple-presence"><i className={connected ? "online" : ""}/><span>{connected ? "Live" : status}</span></div>
    </header>
    <div className="chapple-channel"><span>#</span><div><strong>global</strong><small>One room. Everyone on SparkOS.</small></div></div>
    <div className="chapple-messages" ref={listRef} aria-live="polite" aria-label="Messages">
      {error && <div className="chapple-error" role="alert">{error}</div>}
      {!messages.length && <div className="chapple-empty"><span>✳</span><strong>Welcome to global chat</strong><p>Say hello and start the conversation.</p></div>}
      {messages.map((message, index) => {
        const mine = message.sender_id === user?.id;
        const previous = messages[index - 1];
        const grouped = previous?.sender_id === message.sender_id &&
          new Date(message.created_at).getTime() - new Date(previous.created_at).getTime() < 5 * 60 * 1000;
        return <article key={message.id} className={"chapple-message" + (grouped ? " grouped" : "") + (mine ? " mine" : "")}>
          {!grouped && <div className="chapple-avatar">{mine ? "Y" : displayName({ id: message.sender_id } as User).slice(0, 1).toUpperCase()}</div>}
          <div className="chapple-message-body">
            {!grouped && <div className="chapple-message-meta"><strong>{mine ? "You" : displayName({ id: message.sender_id } as User)}</strong><time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time></div>}
            <p>{message.content}</p>
          </div>
        </article>;
      })}
      <div ref={bottomRef}/>
    </div>
    <form className="chapple-composer" onSubmit={send}>
      <textarea value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={onComposerKeyDown}
        placeholder={connected ? "Message #global…" : "Connecting…"} maxLength={2000} rows={2} disabled={!connected || sending}
        aria-label="Message global chat"/>
      <div className="chapple-composer-footer"><small>Enter to send · Shift + Enter for a new line · {draft.length}/2000</small>
        <button type="submit" disabled={!connected || sending || !draft.trim()} aria-label="Send message">{sending ? "…" : "➤"}</button>
      </div>
    </form>
    <footer className="chapple-footer"><span>{user ? displayName(user, true) : "Guest session"}</span><span>Messages are visible to signed-in SparkOS users.</span></footer>
  </section>;
}

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { CloudAuthResult, CloudStatus } from "../auth/types";
import { ArrowRight, ArrowUpRight, Code2, Eye, EyeOff, Files, GitBranch, Globe, Grid2X2, MessagesSquare, Sparkle, TerminalSquare } from "lucide-react";

type Props = { onContinue: () => void };
type AuthMode = "signin" | "signup";
type OAuthProvider = "google" | "discord" | "github" | "gitlab";

const providers = [
  { id: "google" as const, label: "Google", icon: Globe },
  { id: "discord" as const, label: "Discord", icon: MessagesSquare },
  { id: "github" as const, label: "GitHub", icon: Code2 },
  { id: "gitlab" as const, label: "GitLab", icon: GitBranch },
];

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

async function activateFilesystemProfile(userId: string) {
  const profile = String(userId || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 96) || "default";
  try {
    const filesystem = await import("../files/FilesystemService");
    await filesystem.activateProfile(profile);
  } catch (error) {
    console.warn("[SparkOS filesystem] Profile switch or legacy migration failed:", error);
    try { localStorage.setItem("webos-current-user", profile); } catch { /* Local storage may be unavailable. */ }
  }
}

async function continueWithResult(result: CloudAuthResult, onContinue: () => void): Promise<boolean> {
  if (!result.user || !result.session) return false;
  await activateFilesystemProfile(result.user.id);
  sessionStorage.setItem("webos-session", result.user.email || result.user.id || "webos-account");
  onContinue();
  return true;
}

export function BootExperience({ onContinue }: Props) {
  const [cloud, setCloud] = useState<CloudStatus>({ mode: "starting", message: "Initializing SparkOS services…" });
  const [stage, setStage] = useState<"boot" | "auth" | "local">("boot");
  const [mode, setMode] = useState<AuthMode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const update = () => {
      const next = window.WebOSCloud?.getStatus();
      if (next && active) setCloud(next);
    };
    window.addEventListener("webos:cloud-state", update);

    const boot = async () => {
      try {
        if (!window.WebOSCloud) {
          await new Promise<void>((resolve, reject) => {
            const existing = document.querySelector<HTMLScriptElement>('script[data-webos-cloud]');
            if (existing) {
              existing.addEventListener("load", () => resolve(), { once: true });
              existing.addEventListener("error", () => reject(new Error("Cloud services could not load.")), { once: true });
              return;
            }
            const script = document.createElement("script");
            script.src = "/js/os/desktop/CloudSync.js";
            script.async = true;
            script.dataset.webosCloud = "true";
            script.onload = () => resolve();
            script.onerror = () => reject(new Error("Cloud services could not load."));
            document.head.appendChild(script);
          });
        }
        await window.WebOSCloud?.ready;
        if (!active) return;
        const next = window.WebOSCloud?.getStatus() || { mode: "local" as const, message: "Cloud services are unavailable." };
        setCloud(next);
        if (next.user) {
          await activateFilesystemProfile(next.user.id);
          sessionStorage.setItem("webos-session", next.user.email || next.user.id);
          onContinue();
          return;
        }
        setStage(next.mode === "local" ? "local" : "auth");
      } catch (error) {
        if (!active) return;
        setCloud({ mode: "local", message: getErrorMessage(error) });
        setStage("local");
      }
    };

    void boot();
    return () => {
      active = false;
      window.removeEventListener("webos:cloud-state", update);
    };
  }, [onContinue]);

  const runAuth = useCallback(async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runAuth(async () => {
      const cloudApi = window.WebOSCloud;
      if (!cloudApi) throw new Error("The SparkOS account service is unavailable.");
      const result = mode === "signin"
        ? await cloudApi.signIn(email.trim().toLowerCase(), password)
        : await cloudApi.signUp(email.trim().toLowerCase(), password, name.trim());
      if (mode === "signin") {
        if (!await continueWithResult(result, onContinue)) throw new Error("Sign-in did not return an active session. Please try again.");
      } else if (!await continueWithResult(result, onContinue)) {
        setMessage("Your account was created. Check your email to confirm it, then return here to sign in.");
        setMode("signin");
        setPassword("");
      }
    });
  };

  const signInWithProvider = (provider: OAuthProvider) => runAuth(async () => {
    const cloudApi = window.WebOSCloud;
    if (!cloudApi) throw new Error("The SparkOS account service is unavailable.");
    await cloudApi.signInWithOAuth(provider);
  });

  const continueAsGuest = () => runAuth(async () => {
    const cloudApi = window.WebOSCloud;
    if (!cloudApi) throw new Error("The SparkOS account service is unavailable.");
    const result = await cloudApi.signInAsGuest();
    if (!await continueWithResult(result, onContinue)) throw new Error("SparkOS could not start an active guest session.");
  });

  const resetPassword = () => runAuth(async () => {
    const cloudApi = window.WebOSCloud;
    if (!cloudApi) throw new Error("The SparkOS account service is unavailable.");
    if (!email.trim()) throw new Error("Enter your email address first.");
    await cloudApi.resetPassword(email.trim().toLowerCase());
    setMessage("If an account exists for that address, a password reset email will be sent.");
  });

  const continueLocal = async () => {
    await activateFilesystemProfile("local");
    sessionStorage.setItem("webos-session", "local-session");
    onContinue();
  };


  if (stage === "boot") {
    return (
      <main className="webos-boot-screen" aria-live="polite">
        <div className="webos-boot-mark"><Sparkle size={26} strokeWidth={2.2} aria-hidden="true" /> SparkOS</div>
        <div className="webos-boot-track"><span /></div>
        <p>{cloud.message || "Starting your SparkOS environment…"}</p>
        <span className="webos-boot-version">PERSONAL WEB ENVIRONMENT</span>
      </main>
    );
  }

  if (stage === "local") {
    return (
      <main className="webos-auth-screen webos-auth-screen-local">
        <section className="webos-auth-card webos-auth-local-card">
          <div className="webos-auth-brand"><Sparkle size={24} strokeWidth={2.2} aria-hidden="true" /> SparkOS<span className="webos-auth-brand-dot">.</span></div>
          <div className="webos-auth-eyebrow">LOCAL SESSION</div>
          <h1>Your desktop is ready.</h1>
          <p className="webos-auth-copy">Cloud accounts are unavailable right now. You can still use SparkOS locally on this device.</p>
          <div className="webos-auth-local-status"><span />{cloud.message || "Cloud services are unavailable."}</div>
          <button className="webos-auth-primary" type="button" onClick={continueLocal}>Continue in local mode <ArrowRight size={17} aria-hidden="true" /></button>
          <p className="webos-auth-footnote">Your local files and preferences stay on this device.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="webos-auth-screen webos-auth-screen-v2">
      <section className="webos-auth-shell" aria-label="SparkOS account sign in">
        <aside className="webos-auth-hero">
          <div className="webos-auth-hero-brand">
            <span className="webos-auth-hero-mark" aria-hidden="true"><Sparkle size={26} strokeWidth={2.3} /></span>
            <span><strong>SparkOS</strong><small>BY OPENFIDDLES</small></span>
          </div>
          <div className="webos-auth-hero-copy">
            <h1>Your desktop, in the browser.</h1>
            <p>Apps, files and a real Linux workspace, in one place. Sign in, or start as a guest.</p>
          </div>
          <div className="webos-auth-hero-features"><span><i><Grid2X2 size={14} /></i> Your apps</span><span><i><Files size={14} /></i> Your files</span><span><i><TerminalSquare size={14} /></i> Real Linux</span></div>
          <footer className="webos-auth-hero-footer">A literal OS in the browser <span>·</span> OpenFiddles</footer>
        </aside>
        <div className="webos-auth-card-v2">
        <div className="webos-auth-v2-heading">
          <h1>{mode === "signin" ? "Sign in" : "Create your account."}</h1>
          <p>{mode === "signin" ? "Welcome back. Use your SparkOS account." : "One account for your workspace, apps, and files."}</p>
        </div>
        <form className="webos-auth-v2-form" onSubmit={submit}>
          {mode === "signup" && (
            <label className="webos-auth-v2-field">
              <span>Display name <small>OPTIONAL</small></span>
              <input type="text" autoComplete="nickname" maxLength={48} value={name} onChange={(event) => setName(event.target.value)} disabled={busy} placeholder="Your name" />
            </label>
          )}
          <label className="webos-auth-v2-field">
            <span>Email address</span>
            <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy} placeholder="you@example.com" />
          </label>
          <label className="webos-auth-v2-field">
            <span>Password</span>
            <div className="webos-auth-v2-password">
              <input type={showPassword ? "text" : "password"} minLength={8} autoComplete={mode === "signin" ? "current-password" : "new-password"} required value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} placeholder={mode === "signin" ? "Enter your password" : "At least 8 characters"} />
              <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"} disabled={busy}>{showPassword ? <><EyeOff size={15} /> Hide</> : <><Eye size={15} /> Show</>}</button>
            </div>
          </label>
          {mode === "signin" && <button className="webos-auth-v2-forgot" type="button" onClick={resetPassword} disabled={busy}>Forgot password?</button>}
          <button className="webos-auth-v2-submit" type="submit" disabled={busy}>
            <span>{busy ? "Please wait…" : mode === "signin" ? "Sign in to SparkOS" : "Create account"}</span>
            <span aria-hidden="true">→</span>
          </button>
        </form>
        <div className="webos-auth-v2-switch">
          <span>{mode === "signin" ? "New to SparkOS?" : "Already have an account?"}</span>
          <button type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setMessage(""); setPassword(""); setShowPassword(false); }} disabled={busy}>
            {mode === "signin" ? "Create an account" : "Sign in"}
          </button>
        </div>
        <div className="webos-auth-v2-divider"><span>OR CONTINUE WITH</span></div>
        <div className="webos-auth-v2-providers">
          {providers.map((provider) => (
            <button key={provider.id} type="button" onClick={() => signInWithProvider(provider.id)} disabled={busy}>
              <span className={"webos-auth-v2-provider-mark provider-" + provider.id} aria-hidden="true">{<provider.icon size={17} strokeWidth={1.9} />}</span>
              {provider.label}
            </button>
          ))}
        </div>
        <p className={"webos-auth-v2-message" + (message ? " has-message" : "")} role="status" aria-live="polite">{message}</p>
        <div className="webos-auth-v2-alternatives">
          <button type="button" onClick={continueAsGuest} disabled={busy}>Continue as guest <ArrowUpRight size={15} aria-hidden="true" /></button>
          <button type="button" onClick={continueLocal} disabled={busy}>Use local mode</button>
        </div>
        </div>
      </section>
    </main>
  );
}

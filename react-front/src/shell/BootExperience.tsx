import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { CloudAuthResult, CloudStatus } from "../auth/types";
import { ArrowRight, ArrowUpRight, CalendarDays, Code2, Eye, EyeOff, Files, GitBranch, Globe, Grid2X2, Home, MessagesSquare, Minus, Settings, Sparkle, Square, TerminalSquare, UsersRound, X } from "lucide-react";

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

// Temporary compatibility exception: Safari skips Turnstile until its iOS failure is diagnosed.
function isSafariBrowser(): boolean {
  const ua = navigator.userAgent;
  return /Safari/i.test(ua) && !/(Chrome|CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo)/i.test(ua);
}

// Share one loader across auth actions and recover from a script tag whose load
// event fired before this component attached its listeners (common on fast reloads).
let turnstileLoadPromise: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (turnstileLoadPromise) return turnstileLoadPromise;

  turnstileLoadPromise = new Promise<void>((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>('script[data-webos-turnstile]');
    if (script && (script.dataset.webosTurnstileLoaded === "true" ||
      (script as HTMLScriptElement & { readyState?: string }).readyState === "complete")) {
      script.remove();
      script = null;
    }

    const target = script || document.createElement("script");
    let settled = false;
    const timeout = window.setTimeout(() => finish(new Error("Security verification took too long to load. Check that challenges.cloudflare.com is allowed, then retry.")), 15000);
    const cleanup = () => {
      window.clearTimeout(timeout);
      target.removeEventListener("load", onLoad);
      target.removeEventListener("error", onError);
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };
    const onLoad = () => {
      target.dataset.webosTurnstileLoaded = "true";
      if (window.turnstile) finish();
      else finish(new Error("Cloudflare loaded without its verification API. Disable content blockers for this site and retry."));
    };
    const onError = () => finish(new Error("Security verification could not load. Check that challenges.cloudflare.com is not blocked, then retry."));
    target.addEventListener("load", onLoad, { once: true });
    target.addEventListener("error", onError, { once: true });

    if (!script) {
      target.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      target.async = true;
      target.defer = true;
      target.dataset.webosTurnstile = "true";
      document.head.appendChild(target);
    }
  }).catch((error: unknown) => {
    turnstileLoadPromise = null;
    const stale = document.querySelector<HTMLScriptElement>('script[data-webos-turnstile]');
    if (stale && !window.turnstile) stale.remove();
    throw error;
  });

  return turnstileLoadPromise;
}

async function activateFilesystemProfile(userId: string) {
  const profile = String(userId || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 96) || "default";
  try {
    const filesystem = await import("../files/FilesystemService");
    await filesystem.activateProfile(profile);
  } catch (error) {
    console.warn("[WebOS filesystem] Profile switch or legacy migration failed:", error);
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
  const [captchaVisible, setCaptchaVisible] = useState(false);
  const [captchaReady, setCaptchaReady] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaError, setCaptchaError] = useState("");
  const captchaHost = useRef<HTMLDivElement>(null);
  const captchaId = useRef<string | number | null>(null);
  const pendingAction = useRef<((token: string) => Promise<void>) | null>(null);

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

  const ensureCaptcha = useCallback(async (): Promise<string> => {
    const siteKey = window.WebOSCloud?.getCaptchaSiteKey();
    if (!siteKey || isSafariBrowser()) return "";
    if (captchaToken) return captchaToken;

    setCaptchaVisible(true);
    setCaptchaError("");
    await loadTurnstile();
    setCaptchaReady(true);
    return "";
  }, [captchaToken]);

  useEffect(() => {
    if (!captchaVisible || !captchaReady || !captchaHost.current || !window.turnstile || captchaId.current !== null) return;
    const siteKey = window.WebOSCloud?.getCaptchaSiteKey();
    if (!siteKey) return;

    captchaId.current = window.turnstile.render(captchaHost.current, {
      sitekey: siteKey,
      theme: "auto",
      callback: (token) => {
        setCaptchaToken(token);
        setCaptchaError("");
        setCaptchaVisible(false);
        const action = pendingAction.current;
        pendingAction.current = null;
        if (action) void action(token);
      },
      "expired-callback": () => {
        setCaptchaToken("");
        setCaptchaError("Verification expired. Please complete it again.");
      },
      "error-callback": (errorCode) => {
        setCaptchaToken("");
        setCaptchaError(errorCode
          ? `Verification failed (Cloudflare error ${errorCode}). Check network/content blockers and retry.`
          : "Verification could not be completed. Check your connection and retry.");
      },
    });
  }, [captchaVisible, captchaReady]);

  const runAuth = useCallback(async (action: (token: string) => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const token = await ensureCaptcha();
      if (window.WebOSCloud?.getCaptchaSiteKey() && !isSafariBrowser() && !token) {
        pendingAction.current = async (verifiedToken) => {
          setBusy(true);
          try {
            await action(verifiedToken);
          } catch (error) {
            setMessage(getErrorMessage(error));
          } finally {
            setCaptchaToken("");
            if (captchaId.current !== null) {
              try { window.turnstile?.reset(captchaId.current); } catch { /* Turnstile may already be closed. */ }
            }
            setBusy(false);
          }
        };
        setBusy(false);
        return;
      }
      await action(token);
      if (token) {
        setCaptchaToken("");
        setCaptchaVisible(false);
        if (captchaId.current !== null) {
          try { window.turnstile?.reset(captchaId.current); } catch { /* Turnstile may already be closed. */ }
        }
      }
    } catch (error) {
      setMessage(getErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [busy, ensureCaptcha]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runAuth(async (token) => {
      const cloudApi = window.WebOSCloud;
      if (!cloudApi) throw new Error("The SparkOS account service is unavailable.");
      const result = mode === "signin"
        ? await cloudApi.signIn(email.trim().toLowerCase(), password, token)
        : await cloudApi.signUp(email.trim().toLowerCase(), password, name.trim(), token);
      if (mode === "signin") {
        if (!await continueWithResult(result, onContinue)) throw new Error("Sign-in did not return an active session. Please try again.");
      } else if (!await continueWithResult(result, onContinue)) {
        setMessage("Your account was created. Check your email to confirm it, then return here to sign in.");
        setMode("signin");
        setPassword("");
      }
    });
  };

  const signInWithProvider = (provider: OAuthProvider) => runAuth(async (token) => {
    const cloudApi = window.WebOSCloud;
    if (!cloudApi) throw new Error("The SparkOS account service is unavailable.");
    await cloudApi.signInWithOAuth(provider, token);
  });

  const continueAsGuest = () => runAuth(async (token) => {
    const cloudApi = window.WebOSCloud;
    if (!cloudApi) throw new Error("The SparkOS account service is unavailable.");
    const result = await cloudApi.signInAsGuest(token);
    if (!await continueWithResult(result, onContinue)) throw new Error("SparkOS could not start an active guest session.");
  });

  const resetPassword = () => runAuth(async (token) => {
    const cloudApi = window.WebOSCloud;
    if (!cloudApi) throw new Error("The SparkOS account service is unavailable.");
    if (!email.trim()) throw new Error("Enter your email address first.");
    await cloudApi.resetPassword(email.trim().toLowerCase(), token);
    setMessage("If an account exists for that address, a password reset email will be sent.");
  });

  const continueLocal = async () => {
    await activateFilesystemProfile("local");
    sessionStorage.setItem("webos-session", "local-session");
    onContinue();
  };

  const closeCaptcha = () => {
    setCaptchaVisible(false);
    pendingAction.current = null;
    if (captchaId.current !== null) {
      try { window.turnstile?.remove?.(captchaId.current); } catch { /* Widget may already be removed. */ }
      captchaId.current = null;
    }
    setCaptchaReady(false);
    setCaptchaToken("");
    setBusy(false);
  };

  useEffect(() => () => {
    if (captchaId.current !== null) {
      try { window.turnstile?.remove?.(captchaId.current); } catch { /* Widget may already be removed. */ }
    }
  }, []);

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
            <span>PERSONAL COMPUTING, REIMAGINED</span>
            <h1>Your desktop.<br />Your world.</h1>
            <p>One place for your apps, files, ideas, and Linux workspace.</p>
          </div>
          <div className="webos-auth-preview" aria-hidden="true">
            <div className="webos-auth-preview-top"><span className="webos-auth-preview-lights"><i /><i /><i /></span><b>SparkOS Desktop</b><span className="webos-auth-preview-clock">09:41</span></div>
            <div className="webos-auth-preview-body">
              <div className="webos-auth-preview-rail"><span><Home size={15} /></span><span><Grid2X2 size={15} /></span><span><Files size={15} /></span><span><Settings size={15} /></span></div>
              <div className="webos-auth-preview-workspace">
                <div className="webos-auth-preview-window">
                  <div className="webos-auth-preview-windowbar"><span>Workspace</span><span className="webos-auth-preview-controls"><Minus size={12} /><Square size={11} /><X size={12} /></span></div>
                  <div className="webos-auth-preview-windowbody">
                    <div className="webos-auth-preview-sidebar"><i /><i /><i /><i /></div>
                    <div className="webos-auth-preview-content"><div className="webos-auth-preview-title" /><div className="webos-auth-preview-cards"><i /><i /><i /></div><div className="webos-auth-preview-line" /><div className="webos-auth-preview-line short" /></div>
                  </div>
                </div>
                <div className="webos-auth-preview-dock"><i><Grid2X2 size={15} /></i><i><CalendarDays size={15} /></i><i><Files size={15} /></i><i><Settings size={15} /></i></div>
              </div>
            </div>
          </div>
          <div className="webos-auth-hero-features"><span><i><Grid2X2 size={14} /></i> Your apps</span><span><i><Files size={14} /></i> Your files</span><span><i><TerminalSquare size={14} /></i> Real Linux</span></div>
          <footer className="webos-auth-hero-footer">A literal OS in the browser <span>·</span> OpenFiddles</footer>
        </aside>
        <div className="webos-auth-card-v2">
          <header className="webos-auth-v2-brand-row">
            <span className="webos-auth-v2-access">ACCOUNT ACCESS</span>
            <span className="webos-auth-v2-secure"><i /> SPARKOS ACCOUNT</span>
          </header>
        <div className="webos-auth-v2-heading">
          <p className="webos-auth-v2-eyebrow">{mode === "signin" ? "YOUR WORKSPACE AWAITS" : "GET STARTED WITH SPARKOS"}</p>
          <h1>{mode === "signin" ? "Welcome back." : "Create your account."}</h1>
          <p>{mode === "signin" ? "Sign in to continue to your desktop." : "One account for your workspace, apps, and files."}</p>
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
        <p className="webos-auth-v2-legal">A browser-based operating environment. Your workspace, with real Linux.</p>
        </div>
      </section>
      {captchaVisible && (
        <div className="webos-captcha-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCaptcha(); }}>
          <section className="webos-captcha-dialog" role="dialog" aria-modal="true" aria-labelledby="webos-captcha-title">
            <header>
              <div><h2 id="webos-captcha-title">Security verification</h2><p>Complete the check below to continue.</p></div>
              <button type="button" className="webos-captcha-close" aria-label="Close verification" onClick={closeCaptcha}>×</button>
            </header>
            <div className="webos-captcha-challenge">
              <div ref={captchaHost} />
              {captchaError && (
                <div role="alert">
                  <p>{captchaError}</p>
                  <button type="button" onClick={() => {
                    setCaptchaError("");
                    if (captchaId.current !== null) {
                      try { window.turnstile?.reset(captchaId.current); } catch { /* Widget may have expired. */ }
                    } else {
                      setCaptchaReady(false);
                      void loadTurnstile().then(() => setCaptchaReady(true)).catch((error) => setCaptchaError(getErrorMessage(error)));
                    }
                  }}>Retry verification</button>
                </div>
              )}
            </div>
            <span className="webos-captcha-caption">Protected by Cloudflare Turnstile</span>
          </section>
        </div>
      )}
    </main>
  );
}

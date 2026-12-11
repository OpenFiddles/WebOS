"use client";
import { FormEvent, useMemo, useState } from "react";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { AppWindowIcon, CloudIcon, FilesIcon, LinuxIcon } from "@sparkos/icons";
type Mode = "signin" | "signup";
type Provider = "google" | "github" | "discord" | "gitlab";
const PROVIDERS: { id: Provider; label: string }[] = [
  { id: "google", label: "Google" }, { id: "github", label: "GitHub" },
  { id: "discord", label: "Discord" }, { id: "gitlab", label: "GitLab" },
];
function getSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
}
function getReturnTarget() {
  const requested = new URLSearchParams(window.location.search).get("returnTo");
  if (requested?.startsWith("/") && !requested.startsWith("//")) return requested;
  return process.env.NEXT_PUBLIC_WEBOS_DESKTOP_URL || "https://web-os-iota.vercel.app/";
}
export default function LoginPage() {
  const supabase = useMemo(getSupabase, []);
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);
  function callbackUrl() {
    const url = new URL("/auth/callback", window.location.origin);
    url.searchParams.set("returnTo", getReturnTarget());
    return url.toString();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) { setMessage("Account services are not configured yet."); return; }
    setBusy(true); setMessage(""); setSuccess(false);
    try {
      const result = mode === "signin"
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: callbackUrl() } });
      if (result.error) throw result.error;
      if (mode === "signup" && !result.data.session) {
        setSuccess(true);
        setMessage("Check your email to verify your address. After verification, choose a username and enter your date of birth to finish registration.");
      } else window.location.assign(callbackUrl());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authentication failed.");
    } finally { setBusy(false); }
  }
  async function oauth(provider: Provider) {
    if (!supabase) { setMessage("Account services are not configured yet."); return; }
    setBusy(true); setMessage("");
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: callbackUrl() } });
    if (error) { setMessage(error.message); setBusy(false); }
  }
  async function resetPassword() {
    if (!supabase) { setMessage("Account services are not configured yet."); return; }
    if (!email.trim()) { setMessage("Enter your email address first."); return; }
    setBusy(true); setMessage("");
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: callbackUrl() });
    setMessage(error ? error.message : "If an account exists for that address, a reset email will be sent.");
    setBusy(false);
  }
  return <main className="auth-page">
    <div className="auth-glow auth-glow-one" /><div className="auth-glow auth-glow-two" />
    <section className="auth-card">
      <div className="brand-mark"><AppWindowIcon size={25} /></div>
      <p className="eyebrow">OPENFIDDLES · SPARKOS</p>
      <h1>{mode === "signin" ? "Welcome back." : "Create your account."}</h1>
      <p className="subtitle">A literal OS in the browser!! <span>| With real Linux.</span></p>
      <div className="feature-row"><span><FilesIcon size={15} /> Your workspace</span><span><LinuxIcon size={15} /> Real Linux</span><span><CloudIcon size={15} /> Cloud sync</span></div>
      <form onSubmit={submit}>
        <label>Email address<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="you@example.com" /></label>
        <label>Password<input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={8} value={password} onChange={e => setPassword(e.target.value)} required placeholder="At least 8 characters" /></label>
        <button className="primary-button" type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Continue with email"}</button>
      </form>
      {mode === "signin" && <button className="text-button" type="button" onClick={resetPassword} disabled={busy}>Forgot password?</button>}
      <div className="separator"><span>or continue with</span></div>
      <div className="provider-grid">{PROVIDERS.map(provider => <button key={provider.id} type="button" disabled={busy} onClick={() => oauth(provider.id)}>{provider.label}</button>)}</div>
      {message && <p className={success ? "status success" : "status"} role="status">{message}</p>}
      <p className="switch-mode">{mode === "signin" ? "New to SparkOS?" : "Already have an account?"} <button type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setMessage(""); }}>{mode === "signin" ? "Create an account" : "Sign in"}</button></p>
      {mode === "signup" && <p className="age-note">Standard registration is for people aged 13 or older. Account completion asks for your date of birth after sign-in.</p>}
      <a className="offline-link" href="https://web-os-iota.vercel.app/static/">Use legacy SparkOS (HTML)</a>
    </section>
    <footer>OpenFiddles · SparkOS account services</footer>
  </main>;
}

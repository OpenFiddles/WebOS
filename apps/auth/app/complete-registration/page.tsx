"use client";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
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
function isAtLeast13(value: string) {
  if (!value) return false;
  const dob = new Date(value + "T00:00:00");
  const today = new Date();
  const cutoff = new Date(today.getFullYear() - 13, today.getMonth(), today.getDate());
  return Number.isFinite(dob.getTime()) && dob <= cutoff;
}
export default function CompleteRegistrationPage() {
  const supabase = useMemo(getSupabase, []);
  const [username, setUsername] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!supabase) { setBusy(false); setMessage("Account services are not configured."); return; }
    void supabase.auth.getUser().then(async ({ data, error }) => {
      if (error || !data.user || data.user.is_anonymous) {
        setMessage("Please sign in with a verified account before completing registration.");
        setBusy(false); return;
      }
      setEmail(data.user.email || "");
      const { data: profile, error: profileError } = await supabase.from("profiles").select("user_id").eq("user_id", data.user.id).maybeSingle();
      if (profileError) setMessage("Unable to check your registration status. Please reload.");
      else if (profile) window.location.replace(getReturnTarget());
      setBusy(false);
    });
  }, [supabase]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) { setMessage("Account services are not configured."); return; }
    if (!isAtLeast13(birthDate)) { setMessage("You must be at least 13 years old to create a standard SparkOS account."); return; }
    setSubmitting(true); setMessage("");
    try {
      const { data, error } = await supabase.rpc("complete_account_registration", { p_username: username, p_birth_date: birthDate });
      if (error) throw error;
      if (!data?.registration_completed) throw new Error("Registration could not be confirmed. Please contact support.");
      window.location.replace(getReturnTarget());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Registration could not be completed.");
    } finally { setSubmitting(false); }
  }
  return <main className="auth-page">
    <div className="auth-card completion-card">
      <p className="eyebrow">OPENFIDDLES · SPARKOS</p>
      <h1>Finish setting up your account.</h1>
      <p className="subtitle">Your sign-in is ready. Add the details needed for your SparkOS profile.</p>
      {email && <p className="signed-in-email">Signed in as <strong>{email}</strong></p>}
      {busy ? <p role="status">Checking your account…</p> : <form onSubmit={submit}>
        <label>Username<input value={username} onChange={e => setUsername(e.target.value)} required minLength={3} maxLength={24} pattern="[A-Za-z0-9_]{3,24}" autoComplete="username" placeholder="3–24 letters, numbers, or underscores" /></label>
        <label>Date of birth<input type="date" value={birthDate} onChange={e => setBirthDate(e.target.value)} required max={new Date().toISOString().slice(0, 10)} /></label>
        <p className="age-note">You must be at least 13. Your date of birth is stored in a restricted database schema and is not part of your public profile.</p>
        <button className="primary-button" type="submit" disabled={submitting}>{submitting ? "Saving securely…" : "Complete registration"}</button>
      </form>}
      {message && <p className="status" role="status">{message}</p>}
      <a className="offline-link" href="/">Back to sign in</a>
    </div>
    <footer>OpenFiddles · SparkOS account services</footer>
  </main>;
}

"use client";
import { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";
export default function AuthCallbackPage() {
  const [message, setMessage] = useState("Completing sign-in…");
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) { setMessage("Account services are not configured."); return; }
    const supabase = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    let active = true;
    void (async () => {
      const { data, error } = await supabase.auth.getSession();
      if (!active) return;
      if (error || !data.session) { setMessage(error?.message || "No active session was returned. Please sign in again."); return; }
      const { data: profile, error: profileError } = await supabase.from("profiles").select("user_id").eq("user_id", data.session.user.id).maybeSingle();
      if (!active) return;
      if (profileError) { setMessage("We couldn't check your registration status. Please retry sign-in."); return; }
      const requested = new URLSearchParams(window.location.search).get("returnTo");
      const target = requested?.startsWith("/") && !requested.startsWith("//") ? requested : (process.env.NEXT_PUBLIC_WEBOS_DESKTOP_URL || "https://web-os-iota.vercel.app/");
      if (!profile) {
        const complete = new URL("/complete-registration", window.location.origin);
        complete.searchParams.set("returnTo", target);
        window.location.replace(complete.toString());
      } else window.location.replace(target);
    })();
    return () => { active = false; };
  }, []);
  return <main className="callback-page"><p>{message}</p><a href="/">Return to sign in</a></main>;
}

"use client";

import { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";

export default function AuthCallbackPage() {
  const [message,setMessage] = useState("Completing sign-in…");
  useEffect(() => {
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if(!url||!key){setMessage("Account services are not configured.");return;}
    const supabase=createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    supabase.auth.getSession().then(({data,error})=>{
      if(error){setMessage(error.message);return;}
      if(data.session){
        const requested=new URLSearchParams(window.location.search).get("returnTo");
        const safeRelative=requested?.startsWith("/")&&!requested.startsWith("//");
        const target=safeRelative?requested:(process.env.NEXT_PUBLIC_WEBOS_DESKTOP_URL||"https://web-os-iota.vercel.app/");
        window.location.replace(target);
        return;
      }
      setMessage("No active session was returned. Please sign in again.");
    });
  },[]);
  return <main className="callback-page"><p>{message}</p><a href="/">Return to sign in</a></main>;
}

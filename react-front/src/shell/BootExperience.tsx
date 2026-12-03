import {useCallback,useEffect,useRef,useState} from "react";
import type {FormEvent} from "react";

type CloudUser={id:string;email?:string;is_anonymous?:boolean};
type CloudStatus={mode:"starting"|"ready"|"local";message?:string;user?:CloudUser|null};
type CloudApi={
  ready:Promise<unknown>;
  getStatus:()=>CloudStatus;
  getCaptchaSiteKey:()=>string;
  signIn:(email:string,password:string,token?:string|null)=>Promise<any>;
  signUp:(email:string,password:string,name:string,token?:string|null)=>Promise<any>;
  signInAsGuest:(token?:string|null)=>Promise<any>;
  signInWithOAuth:(provider:string,token?:string|null)=>Promise<any>;
  resetPassword:(email:string,token?:string|null)=>Promise<any>;
};
declare global {
  interface Window {
    WebOSCloud?:CloudApi;
    turnstile?:{
      render:(element:HTMLElement,options:Record<string,any>)=>string|number;
      reset:(id:string|number)=>void;
      remove?:(id:string|number)=>void;
    };
  }
}
type Props={onContinue:()=>void};
export function BootExperience({onContinue}:Props){
  const [cloud,setCloud]=useState<CloudStatus>({mode:"starting",message:"Initializing WebOS services…"});
  const [stage,setStage]=useState<"boot"|"auth"|"local">("boot");
  const [signingIn,setSigningIn]=useState(true);
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [captchaVisible,setCaptchaVisible]=useState(false);
  const [captchaReady,setCaptchaReady]=useState(false);
  const [captchaToken,setCaptchaToken]=useState("");
  const [captchaError,setCaptchaError]=useState("");
  const captchaHost=useRef<HTMLDivElement>(null);
  const captchaId=useRef<string|number|null>(null);
  const pendingAction=useRef<((token:string)=>Promise<void>)|null>(null);

  useEffect(()=>{
    let active=true;
    const update=()=>{const next=window.WebOSCloud?.getStatus();if(next&&active)setCloud(next);};
    window.addEventListener("webos:cloud-state",update);
    const boot=async()=>{
      try{
        if(!window.WebOSCloud){
          await new Promise<void>((resolve,reject)=>{
            const existing=document.querySelector<HTMLScriptElement>('script[data-webos-cloud]');
            if(existing){existing.addEventListener("load",()=>resolve(),{once:true});existing.addEventListener("error",()=>reject(new Error("Cloud services could not load.")),{once:true});return;}
            const script=document.createElement("script");script.src="/js/os/desktop/CloudSync.js";script.async=true;script.dataset.webosCloud="true";
            script.onload=()=>resolve();script.onerror=()=>reject(new Error("Cloud services could not load."));document.head.appendChild(script);
          });
        }
        await window.WebOSCloud?.ready;
        if(!active)return;
        const next=window.WebOSCloud?.getStatus()||{mode:"local" as const,message:"Cloud services are unavailable."};
        setCloud(next);
        if(next.user){sessionStorage.setItem("webos-session",next.user.email||next.user.id);onContinue();return;}
        setStage(next.mode==="local"?"local":"auth");
      }catch(error){
        if(!active)return;
        setCloud({mode:"local",message:error instanceof Error?error.message:"Cloud services are unavailable."});
        setStage("local");
      }
    };
    void boot();
    return()=>{active=false;window.removeEventListener("webos:cloud-state",update);};
  },[onContinue]);

  const ensureCaptcha=useCallback(async()=>{
    const siteKey=window.WebOSCloud?.getCaptchaSiteKey?.();
    if(!siteKey)return "";
    if(captchaToken)return captchaToken;
    setCaptchaVisible(true);
    setCaptchaError("");
    if(!window.turnstile){
      await new Promise<void>((resolve,reject)=>{
        const existing=document.querySelector<HTMLScriptElement>('script[data-webos-turnstile]');
        if(existing){existing.addEventListener("load",()=>resolve(),{once:true});existing.addEventListener("error",()=>reject(new Error("Security verification could not load.")),{once:true});return;}
        const script=document.createElement("script");script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";script.async=true;script.defer=true;script.dataset.webosTurnstile="true";
        script.onload=()=>resolve();script.onerror=()=>reject(new Error("Security verification could not load."));document.head.appendChild(script);
      });
    }
    setCaptchaReady(true);
    return "";
  },[captchaToken]);

  useEffect(()=>{
    if(!captchaVisible||!captchaReady||!captchaHost.current||!window.turnstile||captchaId.current!==null)return;
    const siteKey=window.WebOSCloud?.getCaptchaSiteKey?.();
    if(!siteKey)return;
    captchaId.current=window.turnstile.render(captchaHost.current,{
      sitekey:siteKey,theme:"auto",
      callback:(token:string)=>{setCaptchaToken(token);setCaptchaError("");setCaptchaVisible(false);const action=pendingAction.current;pendingAction.current=null;if(action)void action(token);},
      "expired-callback":()=>{setCaptchaToken("");setCaptchaError("Verification expired. Please complete it again.");},
      "error-callback":()=>{setCaptchaToken("");setCaptchaError("Verification could not be completed. Please retry.");}
    });
  },[captchaVisible,captchaReady]);

  const runAuth=useCallback(async(action:(token:string)=>Promise<void>)=>{
    if(busy)return;
    setBusy(true);setMessage("");
    try{
      const token=await ensureCaptcha();
      if(window.WebOSCloud?.getCaptchaSiteKey?.()&&!token){
        pendingAction.current=async(token:string)=>{setBusy(true);try{await action(token);}catch(error){setMessage(error instanceof Error?error.message:"Authentication failed.");}finally{setCaptchaToken("");if(captchaId.current!==null)try{window.turnstile?.reset(captchaId.current);}catch{}setBusy(false);}};
        setBusy(false);
        return;
      }
      await action(token);
      if(token){setCaptchaToken("");setCaptchaVisible(false);if(captchaId.current!==null)try{window.turnstile?.reset(captchaId.current);}catch{}}
    }catch(error){setMessage(error instanceof Error?error.message:"Authentication failed.");}
    finally{setBusy(false);}
  },[busy,ensureCaptcha]);

  const submit=async(event:FormEvent)=>{
    event.preventDefault();
    await runAuth(async token=>{
      const result=signingIn
        ?await window.WebOSCloud!.signIn(email.trim().toLowerCase(),password,token)
        :await window.WebOSCloud!.signUp(email.trim().toLowerCase(),password,"",token);
      if(result?.session&&result?.user){sessionStorage.setItem("webos-session",result.user.email||result.user.id);onContinue();}
      else setMessage("Account created. Check your email to confirm it, then return here to sign in.");
    });
  };
  const provider=(name:string)=>runAuth(async token=>{await window.WebOSCloud!.signInWithOAuth(name,token);});
  const continueGuest=()=>runAuth(async token=>{const result=await window.WebOSCloud!.signInAsGuest(token);if(result?.user){sessionStorage.setItem("webos-session",result.user.email||result.user.id||"webos-guest");onContinue();}});
  const reset=()=>runAuth(async token=>{await window.WebOSCloud!.resetPassword(email.trim().toLowerCase(),token);setMessage("If that account exists, a password reset email has been sent.");});
  const continueLocal=()=>{sessionStorage.setItem("webos-session","local-session");onContinue();};

  useEffect(()=>()=>{if(captchaId.current!==null)try{window.turnstile?.remove?.(captchaId.current);}catch{}},[]);
  if(stage==="boot")return <main className="webos-boot-screen" aria-live="polite"><div className="webos-boot-mark">WebOS</div><div className="webos-boot-track"><span/></div><p>{cloud.message||"Starting your WebOS environment…"}</p><span className="webos-boot-version">PERSONAL WEB ENVIRONMENT</span></main>;
  if(stage==="local")return <main className="webos-auth-screen"><section className="webos-auth-card"><div className="webos-auth-brand">WebOS</div><h1>Welcome to WebOS</h1><p className="webos-auth-copy">Your desktop is ready. Cloud accounts are currently unavailable, but local apps and files can still work on this device.</p><p className="webos-auth-notice">{cloud.message||"Cloud services are unavailable."}</p><button className="webos-auth-primary" type="button" onClick={continueLocal}>Continue in local mode</button><span className="webos-auth-footnote">Your local data stays on this device.</span></section></main>;
  return <main className="webos-auth-screen"><section className="webos-auth-card" aria-labelledby="webos-auth-title">
    <div className="webos-auth-brand">WebOS</div><div className="webos-auth-eyebrow">YOUR PERSONAL WEB ENVIRONMENT</div>
    <h1 id="webos-auth-title">{signingIn?"Welcome back":"Create your account"}</h1>
    <p className="webos-auth-copy">{signingIn?"Sign in to continue to your WebOS desktop.":"Create an account to sync your WebOS settings and files."}</p>
    <form className="webos-auth-form" onSubmit={submit}>
      <label>Email address<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} disabled={busy}/></label>
      <label>Password<input type="password" minLength={8} autoComplete={signingIn?"current-password":"new-password"} required value={password} onChange={e=>setPassword(e.target.value)} disabled={busy}/></label>
      <button className="webos-auth-primary" type="submit" disabled={busy}>{busy?"Please wait…":signingIn?"Sign in":"Create account"}</button>
    </form>
    <div className="webos-auth-divider"><span>OR CONTINUE WITH</span></div>
    <div className="webos-auth-providers">
      <button type="button" onClick={()=>provider("google")} disabled={busy}>Google</button><button type="button" onClick={()=>provider("discord")} disabled={busy}>Discord</button><button type="button" onClick={()=>provider("github")} disabled={busy}>GitHub</button><button type="button" onClick={()=>provider("gitlab")} disabled={busy}>GitLab</button>
    </div>
    {captchaVisible&&<div className="webos-captcha-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget){setCaptchaVisible(false);pendingAction.current=null;if(captchaId.current!==null){try{window.turnstile?.remove?.(captchaId.current);}catch{}captchaId.current=null;}setCaptchaReady(false);setCaptchaToken("");setBusy(false);}}}><section className="webos-captcha-dialog" role="dialog" aria-modal="true" aria-labelledby="webos-captcha-title"><header><div><h2 id="webos-captcha-title">Security verification</h2><p>Complete the check below to continue.</p></div><button type="button" className="webos-captcha-close" aria-label="Close verification" onClick={()=>{setCaptchaVisible(false);pendingAction.current=null;if(captchaId.current!==null){try{window.turnstile?.remove?.(captchaId.current);}catch{}captchaId.current=null;}setCaptchaReady(false);setCaptchaToken("");setBusy(false);}}>×</button></header><div className="webos-captcha-challenge"><div ref={captchaHost}/>{captchaError&&<p role="alert">{captchaError}</p>}</div><span className="webos-captcha-caption">Protected by Cloudflare Turnstile</span></section></div>}
    <p className="webos-auth-message" role="status" aria-live="polite">{message}</p>
    <button className="webos-auth-link" type="button" onClick={()=>{setSigningIn(!signingIn);setMessage("");setPassword("");}}> {signingIn?"Need an account? Sign up":"Already have an account? Sign in"}</button>
    <button className="webos-auth-link muted" type="button" onClick={reset} disabled={busy}>Forgot password?</button>
    <button className="webos-auth-link muted" type="button" onClick={continueGuest} disabled={busy}>Continue as guest account</button>
    <button className="webos-auth-link muted" type="button" onClick={continueLocal}>Continue without cloud sync</button>
    <span className="webos-auth-footnote">Secure sign-in powered by your WebOS account service.</span>
  </section></main>;
}

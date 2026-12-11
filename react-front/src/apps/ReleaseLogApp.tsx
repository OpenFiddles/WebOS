import {useCallback,useEffect,useRef,useState} from "react";
import {ArrowUpRight,GitCommitHorizontal,RefreshCw} from "lucide-react";
import "./ReleaseLogApp.css";
type Commit={id:string;short_id:string;title:string;message:string;committed_date:string;author_name:string;web_url:string};
const API="https://gitlab.com/api/v4/projects/86941283/repository/commits?ref_name=main&per_page=30";
const fallback:Commit[]=[
{id:"migration-2026-12-07",short_id:"migration",title:"React + TypeScript migration completed",message:"The active desktop shell and application runtime now run on React and TypeScript.",committed_date:"2026-12-07T00:00:00Z",author_name:"SparkOS release notes",web_url:"https://gitlab.com/openfiddles/WebOS"},
{id:"settings-2026-12-07",short_id:"settings",title:"Settings cleanup and preference wiring",message:"Removed duplicate controls, connected supported preferences, and added a local session-lock service.",committed_date:"2026-12-07T00:00:00Z",author_name:"SparkOS release notes",web_url:"https://gitlab.com/openfiddles/WebOS"},
{id:"wallpaper-2026-12-07",short_id:"wallpaper",title:"Animated wallpaper studio",message:"Expanded wallpaper presets, custom images, and ambient motion options.",committed_date:"2026-12-07T00:00:00Z",author_name:"SparkOS release notes",web_url:"https://gitlab.com/openfiddles/WebOS"},
{id:"glass-2026-12-07",short_id:"glass",title:"Experimental Liquid Glass engine",message:"Introduced an optical membrane surface, live dock treatment, and experimental controls.",committed_date:"2026-12-07T00:00:00Z",author_name:"SparkOS release notes",web_url:"https://gitlab.com/openfiddles/WebOS"}
];
export function ReleaseLogApp(){
 const[commits,setCommits]=useState<Commit[]>(fallback),[loading,setLoading]=useState(true),[error,setError]=useState(""),[updated,setUpdated]=useState<number|null>(null),[live,setLive]=useState(false);
 const requestRef=useRef<AbortController|null>(null);
 const refresh=useCallback(async()=>{
  if(!navigator.onLine){setError("Offline — showing the bundled release notes.");setLive(false);setLoading(false);return;}
  requestRef.current?.abort();
  const controller=new AbortController();requestRef.current=controller;
  const timeout=window.setTimeout(()=>controller.abort(),12000);
  setLoading(true);
  try{
   const response=await fetch(API,{headers:{Accept:"application/json"},cache:"no-store",signal:controller.signal});
   if(!response.ok)throw new Error("GitLab returned HTTP "+response.status);
   const data=await response.json() as Commit[];
   if(!Array.isArray(data)||!data.length)throw new Error("The repository returned no commit history.");
   setCommits(data);setLive(true);setError("");setUpdated(Date.now());
  }catch(e){setError((e instanceof Error?e.message:"Unable to refresh")+". Showing bundled notes.");setLive(false);}
  finally{window.clearTimeout(timeout);if(requestRef.current===controller)requestRef.current=null;setLoading(false);}
 },[]);
 useEffect(()=>{void refresh();const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void refresh();},300000);const onVisibility=()=>{if(document.visibilityState==="visible")void refresh();};const onOnline=()=>void refresh();document.addEventListener("visibilitychange",onVisibility);window.addEventListener("online",onOnline);return()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",onVisibility);window.removeEventListener("online",onOnline);requestRef.current?.abort();};},[refresh]);
 return <div className="release-log-app">
  <div className="release-log-hero"><div><span className="release-log-eyebrow">SPARKOS · DEVELOPMENT FEED</span><h1>Release Log</h1><p>Changes from the SparkOS main branch, refreshed automatically.</p></div><button type="button" onClick={()=>void refresh()} disabled={loading}>{loading?<><RefreshCw size={14} className="animate-spin"/>Refreshing…</>:<><RefreshCw size={14}/>Refresh</>}</button></div>
  <div className="release-log-status"><span className={live?"is-live":"is-fallback"}>{live?"● LIVE FROM GITLAB":"● "+(error?"BUNDLED NOTES":"CONNECTING")}</span><span>{updated?"Updated "+new Date(updated).toLocaleTimeString():"Auto-refresh every 5 minutes"}</span></div>
  {error&&<p className="release-log-warning" role="status">{error}</p>}
  <div className="release-log-list">{commits.map((commit,index)=><article className="release-log-entry" key={commit.id}><div className="release-log-marker"><GitCommitHorizontal size={17}/></div><div className="release-log-copy"><div className="release-log-meta"><time dateTime={commit.committed_date}>{new Date(commit.committed_date).toLocaleString([], {dateStyle:"medium",timeStyle:"short"})}</time><code>{commit.short_id}</code></div><h2>{commit.title}</h2><p>{(commit.message||commit.title).split("\n")[0]}</p><small>By {commit.author_name}</small></div><a href={commit.web_url||"https://gitlab.com/openfiddles/WebOS"} target="_blank" rel="noreferrer" aria-label={"View "+commit.short_id+" on GitLab"}><ArrowUpRight size={15}/></a></article>)}</div>
  <footer className="release-log-footer">Source: <a href="https://gitlab.com/openfiddles/WebOS/-/commits/main" target="_blank" rel="noreferrer">OpenFiddles / WebOS · main</a></footer>
 </div>;
}

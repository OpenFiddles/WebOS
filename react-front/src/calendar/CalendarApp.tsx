import { useEffect,useMemo,useState } from "react";
import { list,read,writeText,remove } from "../files/FilesystemService";
import "./CalendarApp.css";
type EventRecord={title:string;notes:string;updatedAt:string};
const key=(d:Date)=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
const path=(k:string)=>"/Documents/Calendar/"+k+".json";
const fromKey=(k:string)=>{const [y,m,d]=k.split("-").map(Number);return new Date(y,m-1,d);};
export function CalendarApp(){
 const [month,setMonth]=useState(()=>new Date(new Date().getFullYear(),new Date().getMonth(),1));
 const [selected,setSelected]=useState(()=>key(new Date()));
 const [events,setEvents]=useState<Record<string,EventRecord>>({});
 const [title,setTitle]=useState("");const [notes,setNotes]=useState("");const [status,setStatus]=useState("Loading calendar…");
 useEffect(()=>{let alive=true;(async()=>{const found:Record<string,EventRecord>={};try{const entries=await list("/Documents/Calendar");for(const e of entries.filter(x=>x.type==="file"&&x.path.endsWith(".json"))){const k=e.path.split("/").pop()!.replace(/\.json$/,"");try{const raw=await read(e.path);const value=JSON.parse(String(raw?.content||"{}"));found[k]={title:String(value.title||""),notes:String(value.notes||""),updatedAt:String(value.updatedAt||"")};}catch{}}}catch{}if(!alive)return;setEvents(found);setStatus("Calendar is ready.");})();return()=>{alive=false;};},[]);
 useEffect(()=>{const event=events[selected];setTitle(event?.title||"");setNotes(event?.notes||"");},[selected,events]);
 const days=useMemo(()=>{const first=new Date(month.getFullYear(),month.getMonth(),1);const start=new Date(first);start.setDate(1-first.getDay());return Array.from({length:42},(_,i)=>{const d=new Date(start);d.setDate(start.getDate()+i);return d;});},[month]);
 const save=async()=>{const value={title:title.trim(),notes,updatedAt:new Date().toISOString()};try{if(!value.title&&!value.notes.trim()){await remove(path(selected)).catch(()=>{});setEvents(old=>{const next={...old};delete next[selected];return next;});setStatus("Event cleared.");return;}await writeText(path(selected),JSON.stringify(value),"application/json");setEvents(old=>({...old,[selected]:value}));setStatus("Saved event for "+fromKey(selected).toLocaleDateString()+".");}catch(e){setStatus("Could not save: "+(e instanceof Error?e.message:String(e)));}};
 const move=(delta:number)=>setMonth(new Date(month.getFullYear(),month.getMonth()+delta,1));
 const today=key(new Date());
 return <div className="calendar-react"><header className="calendar-react-head"><div><h2>Calendar</h2><p>{month.toLocaleDateString(undefined,{month:"long",year:"numeric"})}</p></div><nav><button onClick={()=>move(-1)} aria-label="Previous month">‹</button><button onClick={()=>{setMonth(new Date(new Date().getFullYear(),new Date().getMonth(),1));setSelected(today);}}>Today</button><button onClick={()=>move(1)} aria-label="Next month">›</button></nav></header>
 <div className="calendar-react-layout"><section className="calendar-react-grid"><div className="calendar-react-weekdays">{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(x=><span key={x}>{x}</span>)}</div><div className="calendar-react-days">{days.map(d=>{const k=key(d),has=!!(events[k]?.title||events[k]?.notes);return <button key={k} className={(d.getMonth()!==month.getMonth()?"outside ":"")+(k===today?"today ":"")+(k===selected?"selected ":"")+(has?"has-event":"")} onClick={()=>setSelected(k)}><span>{d.getDate()}</span>{has&&<i/>}</button>;})}</div></section>
 <aside className="calendar-react-editor"><h3>{fromKey(selected).toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric",year:"numeric"})}</h3><label>Event title<input maxLength={100} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Add an event"/></label><label>Notes<textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Details and plans…"/></label><button className="calendar-react-save" onClick={save}>Save event</button><button onClick={()=>{setTitle("");setNotes("");}}>Clear fields</button><small role="status">{status}</small></aside></div>
 <footer>Events are stored locally in your SparkOS Documents filesystem.</footer></div>;
}
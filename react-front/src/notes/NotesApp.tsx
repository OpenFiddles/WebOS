import { useEffect, useMemo, useState } from "react";
import { list, read, writeText, remove } from "../files/FilesystemService";
import "./NotesApp.css";

type Note = { id:string; title:string; content:string; updatedAt:string };
const INDEX_KEY="webos-notes-index";
const LEGACY_KEY="webos-notes-md";
const pathFor=(id:string)=>"/Documents/Notes/"+id+".md";
const uid=()=>Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8);
const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,48)||"note";
function parseFile(id:string,raw:string):Note {
  const match=raw.match(/^<!-- title:(.*?) -->\n/);
  return {id,title:match?decodeURIComponent(match[1]):id,content:match?raw.slice(match[0].length):raw,updatedAt:new Date().toISOString()};
}
function escapeHtml(s:string){return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]||c));}
function markdown(source:string){
  return source.split("\n").map(line=>{
    const h=line.match(/^(#{1,6})\s+(.*)$/);
    if(h){const n=h[1].length;return "<h"+n+">"+escapeHtml(h[2])+"</h"+n+">";}
    if(/^\s*[-*+]\s+/.test(line))return "<p>• "+escapeHtml(line.replace(/^\s*[-*+]\s+/,""))+"</p>";
    if(/^>\s?/.test(line))return "<blockquote>"+escapeHtml(line.replace(/^>\s?/,""))+"</blockquote>";
    let x=escapeHtml(line).replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>").replace(/\*(.+?)\*/g,"<em>$1</em>").replace(/`([^`]+)`/g,"<code>$1</code>");
    return x?"<p>"+x+"</p>":"";
  }).join("");
}
export function NotesApp(){
  const [notes,setNotes]=useState<Note[]>([]);
  const [activeId,setActiveId]=useState("");
  const [title,setTitle]=useState("");
  const [content,setContent]=useState("");
  const [query,setQuery]=useState("");
  const [status,setStatus]=useState("Loading your notes…");
  const [preview,setPreview]=useState(true);
  const [saving,setSaving]=useState(false);
  const active=notes.find(n=>n.id===activeId);
  useEffect(()=>{let alive=true;(async()=>{
    const found:Note[]=[];
    try{
      const raw=localStorage.getItem(INDEX_KEY);
      const idx=raw?JSON.parse(raw):[];
      if(Array.isArray(idx))idx.forEach((n:any)=>{if(n&&typeof n.id==="string"&&!found.some(x=>x.id===n.id))found.push({id:n.id,title:String(n.title||"Untitled"),content:String(n.content||""),updatedAt:String(n.updatedAt||"")});});
    }catch{}
    try{
      const entries=await list("/Documents/Notes");
      for(const e of entries.filter(x=>x.type==="file"&&x.path.endsWith(".md"))){
        const id=e.path.split("/").pop()!.replace(/\.md$/,"");
        if(found.some(n=>n.id===id))continue;
        const file=await read(e.path);found.push(parseFile(id,String(file?.content||"")));
      }
    }catch{}
    try{
      const legacy=localStorage.getItem(LEGACY_KEY);
      if(legacy&&!found.some(n=>n.id==="legacy-notes-md"))found.push({id:"legacy-notes-md",title:"Notes",content:legacy,updatedAt:new Date().toISOString()});
      const oldFile=await read("/Documents/Notes.md");
      if(oldFile?.content&&!found.some(n=>n.id==="legacy-notes-md"))found.push({id:"legacy-notes-md",title:"Notes",content:String(oldFile.content),updatedAt:new Date().toISOString()});
    }catch{}
    if(!alive)return;
    found.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
    if(!found.length)found.push({id:uid(),title:"Welcome to Notes",content:"# Your notes\n\nCreate a note, use **Markdown**, and your work autosaves on this device.",updatedAt:new Date().toISOString()});
    setNotes(found);setActiveId(found[0].id);setTitle(found[0].title);setContent(found[0].content);setStatus("Your notes are ready.");
    try{localStorage.setItem(INDEX_KEY,JSON.stringify(found));}catch{}
  })();return()=>{alive=false;};},[]);
  useEffect(()=>{if(!activeId)return;const t=window.setTimeout(async()=>{
    setSaving(true);const n={id:activeId,title:title.trim()||"Untitled",content,updatedAt:new Date().toISOString()};
    setNotes(old=>old.map(x=>x.id===activeId?n:x));
    try{await writeText(pathFor(activeId),"<!-- title:"+encodeURIComponent(n.title)+" -->\n"+content,"text/markdown");}
    catch(e){setStatus("Saved in browser storage; filesystem unavailable.");}
    try{const next=notes.map(x=>x.id===activeId?n:x);localStorage.setItem(INDEX_KEY,JSON.stringify(next));if(activeId==="legacy-notes-md")localStorage.setItem(LEGACY_KEY,content);}catch{}
    setSaving(false);setStatus("Saved · "+new Date().toLocaleTimeString());
  },650);return()=>window.clearTimeout(t);},[activeId,title,content]);
  const visible=useMemo(()=>notes.filter(n=>(n.title+" "+n.content).toLowerCase().includes(query.toLowerCase())).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),[notes,query]);
  const select=(n:Note)=>{setActiveId(n.id);setTitle(n.title);setContent(n.content);};
  const create=()=>{const n={id:uid(),title:"Untitled note",content:"",updatedAt:new Date().toISOString()};setNotes(old=>[n,...old]);select(n);};
  const deleteNote=async()=>{if(!active||!window.confirm("Delete this note?"))return;try{await remove(pathFor(active.id));}catch{}const rest=notes.filter(n=>n.id!==active.id);setNotes(rest);if(rest.length)select(rest[0]);else{setActiveId("");setTitle("");setContent("");create();}};
  const format=(kind:string)=>{const el=document.querySelector<HTMLTextAreaElement>(".notes-react-editor");if(!el)return;const a=el.selectionStart,b=el.selectionEnd,selected=content.slice(a,b);const wrap:Record<string,[string,string,string]>={heading:["# ","","Heading"],bold:["**","**","bold"],italic:["*","*","italic"],code:["`","`","code"],list:["- ","","List item"],quote:["> ","","Quote"]};const [before,after,fallback]=wrap[kind];const value=content.slice(0,a)+before+(selected||fallback)+after+content.slice(b);setContent(value);requestAnimationFrame(()=>{el.focus();el.setSelectionRange(a+before.length,a+before.length+(selected||fallback).length);});};
  const exportNote=()=>{const url=URL.createObjectURL(new Blob([content],{type:"text/markdown;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=slug(title)+".md";a.click();URL.revokeObjectURL(url);};
  const words=content.trim()?content.trim().split(/\s+/).length:0;
  return <div className="notes-react">
    <aside className="notes-react-sidebar"><div className="notes-react-top"><strong>Notes</strong><button onClick={create}>＋ New note</button></div><input aria-label="Search notes" placeholder="Search notes…" value={query} onChange={e=>setQuery(e.target.value)}/><div className="notes-react-list">{visible.map(n=><button key={n.id} className={n.id===activeId?"active":""} onClick={()=>select(n)}><strong>{n.title||"Untitled"}</strong><small>{n.content.slice(0,76).replace(/\s+/g," ")||"Empty note"}</small></button>)}</div><small className="notes-react-status">{status}</small></aside>
    <main className="notes-react-main"><header className="notes-react-toolbar"><div className="notes-react-formats">{[["heading","H"],["bold","B"],["italic","I"],["code","</>"],["list","• List"],["quote","❝"]].map(([k,v])=><button key={k} onClick={()=>format(k)}>{v}</button>)}</div><div><button onClick={()=>setPreview(x=>!x)}>{preview?"Hide preview":"Show preview"}</button><button onClick={exportNote}>Export .md</button><button onClick={()=>{const el=document.querySelector<HTMLTextAreaElement>(".notes-react-editor");el?.focus();}}>Edit</button><button className="notes-react-danger" onClick={deleteNote}>Delete</button></div></header>
      <input className="notes-react-title" aria-label="Note title" maxLength={100} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Untitled note"/>
      <div className={"notes-react-workspace"+(preview?"":" no-preview")}><textarea className="notes-react-editor" spellCheck value={content} onChange={e=>setContent(e.target.value)} placeholder="Start writing in Markdown…"/>{preview&&<article className="notes-react-preview" dangerouslySetInnerHTML={{__html:markdown(content)}}/>}</div>
      <footer>{saving?"Saving…":status}<span>{words} words · {content.length} characters</span></footer>
    </main>
  </div>;
}

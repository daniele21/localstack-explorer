import { useMemo, useState } from "react";
import { pretty } from "./api";
function Tree({value,label,depth=0}:{value:unknown;label:string;depth?:number}) {
  if(value!==null&&typeof value==="object"){
    const entries=Object.entries(value);
    return <details className="json-node" open={depth===0?true:undefined}><summary><span className="json-key">{label}</span> {Array.isArray(value)?"[ ]":"{ }"} <small>{entries.length} items</small></summary><div className="json-children">{entries.slice(0,500).map(([k,v])=><Tree key={k} label={k} value={v} depth={depth+1}/>)}{entries.length>500&&<small>First 500 entries shown. Use text view for the full preview.</small>}</div></details>;
  }
  return <div className="json-leaf"><span className="json-key">{label}: </span><span className={typeof value==="string"?"json-string":"json-literal"}>{JSON.stringify(value)??"undefined"}</span></div>;
}
export function JsonViewer({text,truncated=false}:{text:string;truncated?:boolean}) {
  const parsed=useMemo(()=>{if(truncated)return {ok:false,value:undefined};try{return {ok:true,value:JSON.parse(text) as unknown};}catch{return {ok:false,value:undefined};}},[text,truncated]);
  const formatted=useMemo(()=>truncated?text:pretty(text),[text,truncated]);
  const [mode,setMode]=useState("text");
  const [query,setQuery]=useState("");
  const [copy,setCopy]=useState("");
  const spans=useMemo(()=>{
    // Literal search, not regex; cap highlighting work for very repetitive previews.
    if(!query)return [{text:formatted,match:false}];
    const hay=formatted.toLowerCase(),needle=query.toLowerCase();const out:{text:string;match:boolean}[]=[];let cursor=0,i=0;
    for(let n=0;n<2000&&(i=hay.indexOf(needle,cursor))!==-1;n++){out.push({text:formatted.slice(cursor,i),match:false},{text:formatted.slice(i,i+query.length),match:true});cursor=i+query.length;}
    out.push({text:formatted.slice(cursor),match:false});return out;
  },[formatted,query]);
  return <div className="json-viewer"><div className="toolbar wrap"><div className="actions">{parsed.ok&&<><button aria-pressed={mode==="text"} onClick={()=>setMode("text")}>Text</button><button aria-pressed={mode==="tree"} onClick={()=>setMode("tree")}>Tree</button></>}<button onClick={async()=>{try{await navigator.clipboard.writeText(text);setCopy("Copied");}catch{setCopy("Copy unavailable");}}}>Copy</button><small role="status">{copy}</small></div><input aria-label="Find in preview" placeholder="Find in preview…" value={query} onChange={e=>{setQuery(e.target.value);setMode("text");}}/></div>
  {mode==="tree"&&parsed.ok?<div className="json-tree"><Tree value={parsed.value} label="root"/></div>:<><small>{query?Math.min(2000,spans.filter(s=>s.match).length)+" highlighted matches":""}</small><pre className="payload">{spans.map((s,i)=>s.match?<mark key={i}>{s.text}</mark>:<span key={i}>{s.text}</span>)}</pre></>}
  </div>;
}

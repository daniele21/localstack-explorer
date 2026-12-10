import {useEffect,useRef,useState} from "react";
import {api,apiUrl} from "./api";
type Page={rows:unknown[];hasMore:boolean;limitReached:boolean};
export function AssociationExport({profile,session,label}:{profile:string;session:string;label:string}){
 const [page,setPage]=useState(0),[more,setMore]=useState(true),[count,setCount]=useState<number>(),[busy,setBusy]=useState(false),[error,setError]=useState(""),[confirmed,setConfirmed]=useState(false),[limit,setLimit]=useState(false);
 const controller=useRef<AbortController|undefined>(undefined);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function perform(action:"preview"|"load"|"download"){
  if(controller.current)return;
  const c=new AbortController();controller.current=c;setBusy(true);setError("");
  const params={profile,session};
  try{
   if(action==="load"){
    const result=await api<Page>("db/associations",{...params,page:String(page)},c.signal);
    if(c.signal.aborted)return;
    setPage(p=>p+1);setMore(result.hasMore);setLimit(result.limitReached);
   }
   if(action==="download"){
    if(!confirmed)return;
    const r=await fetch(apiUrl("db/export",params),{signal:c.signal,cache:"no-store",headers:{"X-Explorer-Intent":"association-export"}});
    if(!r.ok){const e=await r.json();throw Error(e.error??"Export failed");}
    const blob=await r.blob();if(c.signal.aborted)return;
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download="associations-"+profile+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   }else{
    const preview=await api<{count:number}>("db/export-preview",params,c.signal);
    if(!c.signal.aborted)setCount(preview.count);
   }
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Export failed");}
  finally{if(controller.current===c)controller.current=undefined;if(!c.signal.aborted)setBusy(false);}
 }
 return <section className="panel" aria-label="Association export">
  <details><summary>Export associations CSV</summary>
   <p>NomeAzienda, Unita, JobTitle · {label}</p>
   <p className="muted">Partial export of explicit associations loaded into this session. NomeAzienda is the configured tenant label, not a verified legal company name. Archived job titles are excluded. Download does not query the database.</p>
   <div className="toolbar wrap"><div className="actions"><button disabled={busy} onClick={()=>void perform("preview")}>Check cached rows</button><button disabled={busy||!more} onClick={()=>void perform("load")}>{page?"Load next 50 associations":"Load first 50 associations"}</button></div><small>{count===undefined?"Cached rows not checked":count+" associations at last check"} · {page} pages loaded</small></div>
   <small>Each Load action reads at most 50 associations plus one lookahead, using the session query budget and cache. No automatic loading. {limit?"20-page limit reached; more associations exist.":!more?"Last association page reached; data may have changed between reads.":""}</small>
   <p><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I am authorized to save these tenant data locally.</label></p>
   <button className="primary" disabled={busy||!confirmed||count===0} onClick={()=>void perform("download")}>Download CSV</button>
   {error&&<p className="error" role="alert">{error}</p>}
  </details>
 </section>;
}

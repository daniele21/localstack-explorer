import {useEffect,useRef,useState} from "react";
import {apiUrl} from "./api";
export function AssociationExport({profile,session,label,disabled=false,onBusyChange}:{profile:string;session:string;label:string;disabled?:boolean;onBusyChange?:(busy:boolean)=>void}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[confirmed,setConfirmed]=useState(false),[count,setCount]=useState<number>();
 const controller=useRef<AbortController|undefined>(undefined);
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 async function download(){
  if(controller.current||!confirmed||disabled)return;
  const c=new AbortController();controller.current=c;setBusy(true);onBusyChange?.(true);setError("");setCount(undefined);
  try{
   const r=await fetch(apiUrl("db/export-all",{profile,session}),{signal:c.signal,cache:"no-store",headers:{"X-Explorer-Intent":"association-export-all"}});
   if(!r.ok){const e=await r.json();throw Error(e.error??"Export failed");}
   const total=r.headers.get("X-Export-Count");
   if(total===null||!/^\d+$/.test(total))throw Error("Full export could not be verified. Update the server.");
   const blob=await r.blob();if(c.signal.aborted)return;
   const url=URL.createObjectURL(blob),a=document.createElement("a");
   a.href=url;a.download="associations-"+profile+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   setCount(Number(total));
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Export failed");}
  finally{if(controller.current===c){controller.current=undefined;if(!c.signal.aborted){setBusy(false);onBusyChange?.(false);}}}
 }
 function cancel(){controller.current?.abort();controller.current=undefined;setBusy(false);onBusyChange?.(false);setError("Export cancelled. No partial file downloaded.");}
 return <section className="db-export-action" aria-label="Association export">
  <button className="primary" disabled={disabled||busy} onClick={()=>dialog.current?.showModal()}>Export associations CSV</button>
  <dialog ref={dialog} className="org-export-dialog" aria-label="Export associations" onCancel={e=>{if(busy)e.preventDefault();}}><div className="toolbar"><h2>Export associations</h2><button disabled={busy} onClick={()=>dialog.current?.close()}>Close</button></div>
   <p><strong>Azienda, Unita, JobTitle</strong> · {label}</p>
   <p className="muted">Download all explicit associations for active job titles in this tenant, including rows not yet browsed. Azienda is the tenant label.</p>
   <p><label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I am authorized to save these tenant data locally.</label></p>
   <div className="actions"><button className="primary" disabled={busy||!confirmed} onClick={()=>void download()}>{busy?"Reading associations…":"Download all CSV"}</button>{busy&&<button onClick={cancel}>Cancel export</button>}</div>
   {busy&&<p role="status">Reading in bounded pages. Progress is visible in Security &amp; Activity. Cancelling stops further pages after any current read.</p>}
   {count!==undefined&&<p role="status">{count.toLocaleString()} associations exported · complete traversal</p>}
   <details><summary>Export limits</summary><p className="muted">20,000 associations, 8 MiB CSV, remaining session query budget and 90-second export window. No partial download on failure. Repeated downloads reuse the completed in-memory export. Concurrent tenant updates may affect the result.</p></details>
   {error&&<p className="error" role="alert">{error}</p>}
  </dialog>
 </section>;
}

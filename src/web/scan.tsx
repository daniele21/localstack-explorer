import { useEffect, useRef, useState } from "react";
import { api, sizeLabel, dateLabel } from "./api";
type Item={key:string;size:number;modified?:string};
type ScanPage={oldest?:string;newest?:string;count:number;bytes:number;matches:Item[];next?:string};
type Result={oldest?:string;newest?:string;count:number;bytes:number;totalMatches:number;matches:Item[];pages:number;status:"running"|"complete"|"stopped"|"error";error?:string;scope:string;query:string};
export function BucketScan({bucket,prefix,onOpen,initialSearch=""}:{bucket:string;prefix:string;onOpen:(key:string)=>void;initialSearch?:string}) {
  const [query,setQuery]=useState(initialSearch);
  const [scope,setScope]=useState("bucket");
  const [result,setResult]=useState<Result>();
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function start(search:string) {
    controller.current?.abort();
    const c=new AbortController(); controller.current=c;
    const target=scope==="prefix"?prefix:"";
    let next:string|undefined;
    let r:Result={count:0,bytes:0,totalMatches:0,matches:[],pages:0,status:"running",scope:target,query:search};
    setResult(r);
    const seen=new Set<string>();
    try {
      do {
        const page=await api<ScanPage>("s3/scan",{bucket,prefix:target,search,token:next},c.signal);
        if(c.signal.aborted||controller.current!==c)return;
        r={...r,oldest:[r.oldest,page.oldest].filter((x):x is string=>!!x).sort()[0],newest:[r.newest,page.newest].filter((x):x is string=>!!x).sort().at(-1),count:r.count+page.count,bytes:r.bytes+page.bytes,totalMatches:r.totalMatches+page.matches.length,matches:[...r.matches,...page.matches].slice(0,1000),pages:r.pages+1};
        setResult(r);
        next=page.next;
        if(next&&seen.has(next))throw Error("Repeated continuation token");
        if(next)seen.add(next);
      } while(next&&!c.signal.aborted);
      if(controller.current===c&&!c.signal.aborted)setResult({...r,status:"complete"});
    } catch(e) {
      if(controller.current===c&&!c.signal.aborted)setResult({...r,status:"error",error:e instanceof Error?e.message:String(e)});
    }
  }
  useEffect(()=>{if(initialSearch)void start(initialSearch)},[]);
  function stop(){controller.current?.abort();setResult(r=>r?{...r,status:"stopped"}:r);}
  return <section className="scan"><form className="toolbar wrap" onSubmit={e=>{e.preventDefault();if(query.trim())void start(query.trim());}}>
    <input aria-label="Search full bucket" placeholder="Search artifact path…" value={query} onChange={e=>setQuery(e.target.value)}/>
    <label>Scope <select value={scope} onChange={e=>setScope(e.target.value)}><option value="bucket">Entire bucket</option><option value="prefix">Current folder</option></select></label>
    <div className="actions"><button type="submit" disabled={!query.trim()||result?.status==="running"}>Search</button><button type="button" disabled={result?.status==="running"} onClick={()=>void start("")}>Storage summary</button>{result?.status==="running"&&<button type="button" onClick={stop}>Stop</button>}{result&&result.status!=="running"&&<button type="button" onClick={()=>setResult(undefined)}>Clear</button>}</div>
  </form>
  {result&&<div aria-live="polite" className="notice"><strong>{result.status==="complete"?"Scan complete":result.status==="running"?"Scanning…":result.status==="stopped"?"Scan stopped — partial results":"Scan failed — partial results"}</strong><p>{result.scope||"Entire bucket"} · {result.count.toLocaleString()} {result.count===1?"object":"objects"} · {sizeLabel(result.bytes)} · {result.pages} {result.pages===1?"page":"pages"}</p>{(result.oldest||result.newest)&&<dl className="context-grid"><div><dt>Oldest object modification</dt><dd>{dateLabel(result.oldest)}</dd></div><div><dt>Newest object modification</dt><dd>{dateLabel(result.newest)}</dd></div></dl>}<small>Current object versions only. Not a transactional snapshot; dates are object modifications, not folder creation.</small>{result.error&&<p role="alert">{result.error}</p>}{result.query&&<p>{result.totalMatches.toLocaleString()} {result.totalMatches===1?"match":"matches"} for “{result.query}”{result.totalMatches>1000?" · first 1,000 shown":""}</p>}</div>}
  {result?.matches.length? <div className="scan-results"><table><thead><tr><th>Path</th><th>Size</th><th>Last modified (S3)</th></tr></thead><tbody>{result.matches.map(o=><tr key={o.key}><td><button className="link" onClick={()=>onOpen(o.key)}>{o.key}</button></td><td>{sizeLabel(o.size)}</td><td>{dateLabel(o.modified)}</td></tr>)}</tbody></table></div>:null}
  </section>;
}

import { useState } from "react";
import { api, apiUrl, dateLabel, pretty, sizeLabel } from "./api";
import { useResource } from "./useResource";
import { BucketScan } from "./scan";
import { JsonViewer } from "./json-viewer";
type Bucket={name:string;created?:string};
type Page={folders:string[];objects:{key:string;size:number;modified?:string}[];next?:string};
type Preview={text:string;size:number;type?:string;modified?:string;etag?:string;version?:string;metadata?:Record<string,string>;binary:boolean;truncated:boolean};
type Versions={versions:{id:string;latest?:boolean;size?:number;modified?:string}[];deleteMarkers:{id:string;latest?:boolean;modified?:string}[];nextKey?:string;nextVersion?:string};
function ObjectDetail({bucket,object,onClose}:{bucket:string;object:string;onClose:()=>void}) {
  const [version,setVersion]=useState<string|undefined>();
  const [markers,setMarkers]=useState<{keyMarker?:string;versionMarker?:string}>({});
  const [showVersions,setShowVersions]=useState(false);
  const params={bucket,key:object,version};
  const preview=useResource(s=>api<Preview>("s3/preview",params,s),JSON.stringify(params));
  const versions=useResource(s=>showVersions?api<Versions>("s3/versions",{bucket,key:object,...markers},s):Promise.resolve(undefined),JSON.stringify([bucket,object,showVersions,markers]));
  const p=preview.data;
  return <section className="panel detail"><div className="toolbar"><div><div className="eyebrow">OBJECT INSPECTOR</div><h2 className="break">{object}</h2></div><button onClick={onClose}>Close</button></div>
    <div className="toolbar wrap"><a className="button primary" href={apiUrl("s3/download",params)} download={object.split("/").filter(Boolean).at(-1)||"object"}>Download</a><button onClick={()=>setShowVersions(v=>!v)}>{showVersions?"Hide versions":"Versions"}</button><button onClick={()=>setVersion(undefined)} disabled={!version}>Current</button></div>
    {showVersions&&<div className="version-list">{versions.error&&<p className="error">{versions.error}</p>}{versions.loading&&<p>Loading versions…</p>}{versions.data?.versions.map(v=><button key={v.id} className={version===v.id?"selected":""} onClick={()=>setVersion(v.id)}>{v.latest?"Latest · ":""}{v.id} · {dateLabel(v.modified)}</button>)}{versions.data?.deleteMarkers.map(v=><p key={v.id}>Delete marker · {v.id} · {dateLabel(v.modified)}</p>)}{versions.data?.nextKey&&<button onClick={()=>setMarkers({keyMarker:versions.data?.nextKey,versionMarker:versions.data?.nextVersion})}>Next versions</button>}<button onClick={()=>setMarkers({})}>First page</button></div>}
    {preview.error&&<p role="alert" className="error">{preview.error}</p>}{preview.loading&&<p className="muted">Loading preview…</p>}
    {p&&<><p className="muted">{sizeLabel(p.size)} · {p.type??"Unknown type"} · {dateLabel(p.modified)}</p>{p.truncated&&<p className="notice">Preview limited to first 256 KiB. Download for full content.</p>}{p.binary?<p className="notice">Binary object. Download to inspect.</p>:<JsonViewer key={version??"current"} text={p.text} truncated={p.truncated}/>}<details><summary>Metadata</summary><pre>{pretty({...p,text:undefined})}</pre></details></>}
  </section>;
}
export function S3Explorer() {
  const buckets=useResource(s=>api<Bucket[]>("s3/buckets",{},s),"buckets");
  const [bucket,setBucket]=useState("");
  const [prefix,setPrefix]=useState("");
  const [token,setToken]=useState<string|undefined>();
  const [history,setHistory]=useState<(string|undefined)[]>([]);
  const [search,setSearch]=useState("");
  const [object,setObject]=useState("");
  const selected=bucket||buckets.data?.[0]?.name||"";
  const page=useResource(s=>selected?api<Page>("s3/objects",{bucket:selected,prefix,token},s):Promise.resolve({folders:[],objects:[]}),JSON.stringify([selected,prefix,token]));
  const data=page.data;
  const matches=(value:string)=>value.toLowerCase().includes(search.toLowerCase());
  function navigate(next:string){setPrefix(next);setToken(undefined);setHistory([]);setSearch("");setObject("");}
  const parts=prefix.split("/").filter(Boolean);
  return <section><p className="description">Browse stored artifacts, inspect JSON and download objects without modifying buckets.</p>
    <div className="panel"><div className="toolbar wrap"><label>Bucket <select value={selected} onChange={e=>{setBucket(e.target.value);navigate("");}}>{(buckets.data??[]).map(b=><option key={b.name}>{b.name}</option>)}</select></label><button onClick={()=>{buckets.refresh();page.refresh();}}>Refresh</button></div>
      {buckets.error&&<p className="error" role="alert">{buckets.error}</p>}{buckets.loading&&!buckets.data&&<p>Loading buckets…</p>}{buckets.data?.length===0&&<p className="empty">No buckets found.</p>}
      {selected&&<><div className="crumbs"><button onClick={()=>navigate("")}>{selected}</button>{parts.map((p,i)=><span key={i}> / <button onClick={()=>navigate(parts.slice(0,i+1).join("/")+"/")}>{p}</button></span>)}</div>
        <BucketScan key={JSON.stringify([selected,prefix])} bucket={selected} prefix={prefix} onOpen={setObject}/>
        <input aria-label="Filter current page" placeholder="Filter this page by name…" value={search} onChange={e=>setSearch(e.target.value)}/>
        {page.error&&<p role="alert" className="error">{page.error}</p>}{page.loading&&<p className="muted">Loading objects…</p>}
        <div className="table-scroll"><table><thead><tr><th>Name</th><th>Size</th><th>Modified</th></tr></thead><tbody>
          {prefix&&<tr><td colSpan={3}><button className="link" onClick={()=>navigate(parts.length>1?parts.slice(0,-1).join("/")+"/":"")}>↰ Parent folder</button></td></tr>}
          {data?.folders.filter(matches).map(f=><tr key={f}><td><button className="link" onClick={()=>navigate(f)}>▸ {f.slice(prefix.length)}</button></td><td>—</td><td>—</td></tr>)}
          {data?.objects.filter(o=>matches(o.key)).map(o=><tr key={o.key} className={object===o.key?"selected":""}><td><button className="link" onClick={()=>setObject(o.key)}>▤ {o.key.slice(prefix.length)||o.key}</button></td><td>{sizeLabel(o.size)}</td><td>{dateLabel(o.modified)}</td></tr>)}
        </tbody></table></div>{data&&!data.folders.filter(matches).length&&!data.objects.filter(o=>matches(o.key)).length&&<p className="empty">No matching objects on this page.</p>}
        <div className="toolbar"><small>Page {history.length+1} · up to 200 entries</small><div className="actions"><button disabled={!history.length} onClick={()=>{setToken(history.at(-1));setHistory(h=>h.slice(0,-1));}}>Previous</button><button disabled={!data?.next} onClick={()=>{setHistory(h=>[...h,token]);setToken(data?.next);}}>Next</button></div></div></>}
    </div>{object&&selected&&<ObjectDetail key={selected+"/"+object} bucket={selected} object={object} onClose={()=>setObject("")}/>}</section>;
}

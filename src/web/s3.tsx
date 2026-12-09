import { useState, useEffect, useRef } from "react";
import { api, apiUrl, dateLabel, pretty, sizeLabel } from "./api";
import { useResource } from "./useResource";
import { BucketScan } from "./scan";
import { JsonViewer } from "./json-viewer";
import { ContextSummary, CopyLink } from "./resource-context";
import { resourceLink } from "./context";
import { ActivityView } from "./activity";
import { objectLabel,type Activity } from "../shared/activity";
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
  const detailRef=useRef<HTMLElement>(null);
  useEffect(()=>{detailRef.current?.scrollIntoView({block:"start"});},[]);
  return <section ref={detailRef} className="panel detail"><div className="toolbar"><div><div className="eyebrow">OBJECT INSPECTOR</div><h2 className="break">{objectLabel(object)}</h2><p className="muted break">s3://{bucket}/{object}</p></div><button onClick={onClose}>Close</button></div>
    <div className="toolbar wrap"><a className="button primary" href={apiUrl("s3/download",params)} download={object.split("/").filter(Boolean).at(-1)||"object"}>Download</a><CopyLink href={resourceLink({tab:"s3",bucket,key:object})}/><button onClick={()=>setShowVersions(v=>!v)}>{showVersions?"Hide versions":"Versions"}</button><button onClick={()=>setVersion(undefined)} disabled={!version}>Current</button></div>
    {showVersions&&<div className="version-list">{versions.error&&<p className="error">{versions.error}</p>}{versions.loading&&<p>Loading versions…</p>}{versions.data?.versions.map(v=><button key={v.id} className={version===v.id?"selected":""} onClick={()=>setVersion(v.id)}>{v.latest?"Latest · ":""}{v.id} · {dateLabel(v.modified)}</button>)}{versions.data?.deleteMarkers.map(v=><p key={v.id}>Delete marker · {v.id} · {dateLabel(v.modified)}</p>)}{versions.data?.nextKey&&<button onClick={()=>setMarkers({keyMarker:versions.data?.nextKey,versionMarker:versions.data?.nextVersion})}>Next versions</button>}<button onClick={()=>setMarkers({})}>First page</button></div>}
    {preview.error&&<p role="alert" className="error">{preview.error}</p>}{preview.loading&&<p className="muted">Loading preview…</p>}
    {p&&<><dl className="context-grid"><div><dt>Last modified (S3)</dt><dd>{dateLabel(p.modified)}</dd></div><div><dt>Size</dt><dd>{sizeLabel(p.size)}</dd></div><div><dt>Content type</dt><dd>{p.type??"Unknown"}</dd></div></dl>{!p.binary&&!p.truncated&&<ContextSummary value={p.text} bucket={bucket}/>}<ContextSummary value={p.metadata} bucket={bucket}/>{p.truncated&&<p className="notice">Preview limited to first 256 KiB. Download for full content.</p>}{p.binary?<p className="notice">Binary object. Download to inspect.</p>:<JsonViewer key={version??"current"} text={p.text} truncated={p.truncated}/>}<details><summary>Metadata</summary><pre>{pretty({...p,text:undefined})}</pre></details></>}
  </section>;
}
export function S3Explorer({initial}:{initial:{bucket:string;key:string;search:string}}) {
  const buckets=useResource(s=>api<Bucket[]>("s3/buckets",{},s),"buckets");
  const [bucket,setBucket]=useState(initial.bucket);
  const [prefix,setPrefix]=useState(initial.key.includes("/")?initial.key.slice(0,initial.key.lastIndexOf("/")+1):"");
  const [token,setToken]=useState<string|undefined>();
  const [history,setHistory]=useState<(string|undefined)[]>([]);
  const [search,setSearch]=useState("");
  const [object,setObject]=useState(initial.key);
  const [sort,setSort]=useState("recent");
  const [view,setView]=useState(initial.key||initial.search?"folders":"activity");
  const selected=bucket||buckets.data?.[0]?.name||"";
  const page=useResource(s=>selected?api<Page>("s3/objects",{bucket:selected,prefix,token},s):Promise.resolve({folders:[],objects:[]}),JSON.stringify([selected,prefix,token]));
  const data=page.data;
  const activity=useResource(s=>selected?api<Activity>("s3/activity",{bucket:selected,prefix},s):Promise.resolve(undefined),JSON.stringify([selected,prefix,"activity"]));
  const folderStats=new Map(activity.data?.folders.map(f=>[f.prefix,f])??[]);
  const matches=(value:string)=>value.toLowerCase().includes(search.toLowerCase());
  function navigate(next:string){setPrefix(next);setToken(undefined);setHistory([]);setSearch("");setObject("");}
  const parts=prefix.split("/").filter(Boolean);
  return <section><p className="description">Browse stored artifacts, inspect JSON and download objects without modifying buckets.</p>
    <div className="panel"><div className="toolbar wrap"><label>Bucket <select value={selected} onChange={e=>{setBucket(e.target.value);navigate("");}}>{(buckets.data??[]).map(b=><option key={b.name}>{b.name}</option>)}</select></label><button onClick={()=>{buckets.refresh();page.refresh();activity.refresh();}}>Refresh</button></div>
      {buckets.error&&<p className="error" role="alert">{buckets.error}</p>}{buckets.loading&&!buckets.data&&<p>Loading buckets…</p>}{buckets.data?.length===0&&<p className="empty">No buckets found.</p>}
      {selected&&<><div className="crumbs"><button onClick={()=>navigate("")}>{selected}</button>{parts.map((p,i)=><span key={i}> / <button onClick={()=>navigate(parts.slice(0,i+1).join("/")+"/")}>{p}</button></span>)}</div>
        <p className="muted">Bucket created: {dateLabel(buckets.data?.find(b=>b.name===selected)?.created)}</p><div className="toolbar wrap"><div className="actions"><button aria-pressed={view==="activity"} onClick={()=>setView("activity")}>Activity</button><button aria-pressed={view==="folders"} onClick={()=>setView("folders")}>Folders</button></div><small>Current location: {prefix||"Entire bucket"}</small></div>
        {view==="activity"?<ActivityView bucket={selected} data={activity.data} loading={activity.loading} error={activity.error} onRefresh={activity.refresh} onOpen={setObject} onBrowse={p=>{navigate(p);setView("folders");}}/>:<>
        <BucketScan key={JSON.stringify([selected,prefix])} bucket={selected} prefix={prefix} onOpen={setObject} initialSearch={initial.search}/>
        <div className="toolbar wrap"><input aria-label="Filter current page" placeholder="Filter this page by name…" value={search} onChange={e=>setSearch(e.target.value)}/><label>Sort this page <select value={sort} onChange={e=>setSort(e.target.value)}><option value="name">Name</option><option value="recent">Newest modified</option><option value="oldest">Oldest modified</option></select></label></div>
        {page.error&&<p role="alert" className="error">{page.error}</p>}{page.loading&&<p className="muted">Loading objects…</p>}
        <div className="table-scroll"><table><thead><tr><th>Name</th><th>Size</th><th>Last modified (S3)</th></tr></thead><tbody>
          {prefix&&<tr><td colSpan={3}><button className="link" onClick={()=>navigate(parts.length>1?parts.slice(0,-1).join("/")+"/":"")}>↰ Parent folder</button></td></tr>}
          {data?.folders.filter(matches).sort((a,b)=>sort==="name"?a.localeCompare(b):sort==="recent"?(folderStats.get(b)?.newest??"").localeCompare(folderStats.get(a)?.newest??""):(folderStats.get(a)?.newest??"").localeCompare(folderStats.get(b)?.newest??"")).map(f=><tr key={f}><td><button className="link" onClick={()=>navigate(f)}>▸ {f.slice(prefix.length)}</button></td><td>{folderStats.has(f)?sizeLabel(folderStats.get(f)!.bytes):"—"}</td><td>{folderStats.has(f)?<>{dateLabel(folderStats.get(f)!.newest)}<small>{folderStats.get(f)!.count} objects{activity.data?.partial?" (partial)":""} · latest descendant</small></>:<small>{activity.loading?"Scanning…":"No object date available"}</small>}</td></tr>)}
          {data?.objects.filter(o=>matches(o.key)).sort((a,b)=>sort==="name"?a.key.localeCompare(b.key):sort==="recent"?(Date.parse(b.modified??"")||0)-(Date.parse(a.modified??"")||0):(Date.parse(a.modified??"")||0)-(Date.parse(b.modified??"")||0)).map(o=><tr key={o.key} className={object===o.key?"selected":""}><td><button className="link" onClick={()=>setObject(o.key)}>▤ {objectLabel(o.key)}</button><small className="path-hint" title={o.key}>{o.key.slice(prefix.length)||o.key}</small></td><td>{sizeLabel(o.size)}</td><td>{dateLabel(o.modified)}</td></tr>)}
        </tbody></table></div>{data&&!data.folders.filter(matches).length&&!data.objects.filter(o=>matches(o.key)).length&&<p className="empty">No matching objects on this page.</p>}
        <div className="toolbar"><small>Page {history.length+1} · up to 200 entries</small><div className="actions"><button disabled={!history.length} onClick={()=>{setToken(history.at(-1));setHistory(h=>h.slice(0,-1));}}>Previous</button><button disabled={!data?.next} onClick={()=>{setHistory(h=>[...h,token]);setToken(data?.next);}}>Next</button></div></div></>}
        </>}
    </div>{object&&selected&&<ObjectDetail key={selected+"/"+object} bucket={selected} object={object} onClose={()=>setObject("")}/>}</section>;
}

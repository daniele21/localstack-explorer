import { useState } from "react";
import { api,dateLabel,sizeLabel } from "./api";
import { extractContext } from "./context";
import { objectLabel,type Activity,type ActivityGroup,type ActivityObject } from "../shared/activity";
import { useResource } from "./useResource";
function GroupContext({bucket,group}:{bucket:string;group:ActivityGroup}){
 const sample=group.sample;
 const info=useResource(s=>sample?api<{text:string;binary:boolean;truncated:boolean}>("s3/preview",{bucket,key:sample.key},s):Promise.resolve(undefined),JSON.stringify([bucket,sample?.key]));
 const fields=info.data&&!info.data.binary&&!info.data.truncated?extractContext(info.data.text):[];
 const labels=fields.filter(f=>["Job title","Role","Company","Job type","Artifact type"].includes(f.label)).filter((f,i,a)=>a.findIndex(x=>x.label===f.label&&x.value===f.value)===i).slice(0,3);
 return labels.length?<small title={sample?.key}>{labels.map(x=>x.value).join(" · ")}</small>:null;
}
function ObjectRows({rows,onOpen}:{rows:ActivityObject[];onOpen:(key:string)=>void}){
 return <div className="table-scroll"><table><thead><tr><th>Artifact</th><th>Last modified</th><th>Size</th></tr></thead><tbody>{rows.map(o=><tr key={o.key}><td><button className="link" onClick={()=>onOpen(o.key)}>{objectLabel(o.key)}</button><small className="path-hint" title={o.key}>{o.key}</small></td><td>{dateLabel(o.modified)}</td><td>{sizeLabel(o.size)}</td></tr>)}</tbody></table></div>;
}
export function ActivityView({bucket,data,loading,error,onRefresh,onBrowse,onOpen}:{bucket:string;data?:Activity;loading:boolean;error?:string;onRefresh:()=>void;onBrowse:(prefix:string)=>void;onOpen:(key:string)=>void}){
 const [filter,setFilter]=useState("");const [selected,setSelected]=useState<string|undefined>();
 const match=(s:string)=>s.toLowerCase().includes(filter.toLowerCase());
 const groups=data?.groups.filter(g=>match(g.prefix)||match(g.label))??[];
 const group=groups.find(g=>g.prefix===selected);
 return <section className="activity-view">
  <div className="toolbar wrap"><div><h2>Recent activity</h2><small>Grouped by stored paths. Dates come from S3 object modifications.</small></div><button onClick={onRefresh}>Refresh activity</button></div>
  {loading&&<p className="muted" role="status">Scanning object metadata…</p>}{error&&<p className="error" role="alert">{error}</p>}
  {data&&<><div className="metrics"><article><small>OBJECTS SCANNED</small><strong>{data.count.toLocaleString()}</strong></article><article><small>STORAGE SCANNED</small><strong>{sizeLabel(data.bytes)}</strong></article><article><small>GROUPS FOUND</small><strong>{data.groupCount}</strong></article></div>
   {data.partial&&<p className="notice">Partial scan — up to 20,000 objects. Narrow the folder for complete results. Newest here means newest among scanned objects.</p>}
   <p className="muted">Scanned {dateLabel(data.scannedAt)} · {data.groups.length} of {data.groupCount} groups displayed.</p>
   <div className="toolbar"><h2>Resource groups</h2><input aria-label="Filter activity groups" placeholder="Find group or identifier…" value={filter} onChange={e=>{setFilter(e.target.value);setSelected(undefined);}}/></div>
   <div className="table-scroll"><table><thead><tr><th>Group / context</th><th>Objects</th><th>First activity</th><th>Latest activity</th><th>Size</th></tr></thead><tbody>{groups.map((g,i)=><tr key={g.prefix} className={selected===g.prefix?"selected":""}><td><button className="link" onClick={()=>setSelected(selected===g.prefix?undefined:g.prefix)}>{g.label}{g.id?" · "+g.id.slice(0,8):""}</button>{i<8&&<GroupContext bucket={bucket} group={g}/>}<small className="path-hint" title={g.prefix}>{g.prefix||"Bucket root"}</small></td><td>{g.count}</td><td>{dateLabel(g.oldest)}</td><td>{dateLabel(g.newest)}</td><td>{sizeLabel(g.bytes)}</td></tr>)}</tbody></table></div>
   {!groups.length&&<p className="empty">No matching groups.</p>}
   {group&&<div className="panel activity-detail"><div className="toolbar"><h2>{group.label} · latest {group.recent.length} objects</h2><button onClick={()=>onBrowse(group.prefix)}>Browse group</button></div><ObjectRows rows={group.recent} onOpen={onOpen}/></div>}
   <h2 className="activity-heading">Latest objects</h2><ObjectRows rows={data.recent.filter(o=>match(o.key)||match(objectLabel(o.key)))} onOpen={onOpen}/>
  </>}
 </section>;
}

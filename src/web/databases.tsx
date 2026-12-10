import {useState,useEffect,useRef} from "react";
import {api,dateLabel,tenantAction} from "./api";
import {TenantAccessCheck} from "./tenant-access-check";
import {useResource} from "./useResource";
import {SecurityActivity} from "./security-activity";
import {AssociationExport} from "./association-export";
type Profile={id:string;label:string;port:number;database:string;sslmode:string};
type Kind="job-titles"|"units";
type AuthMode="reader"|"application-readonly";
type Tenant={id:string;label:string;available:boolean;reason?:string;mode?:"platform"|"dedicated";authMode?:AuthMode};
type Catalog={enabled:boolean;tenants:Tenant[]};
type Managed={id:string;label:string;token:string;database:string;authMode?:AuthMode};
type RecordRow={id:number;name:string;customer_id?:string;parent_id?:number;parent_name?:string;category_id?:number;is_core_business?:boolean;created_at?:string;updated_at?:string;confirmed_at?:string;related_count?:number};
type Overview={database:string;readOnly:boolean;jobTitles?:number;units?:number;lastJobTitleUpdate?:string;lastUnitUpdate?:string};
type Page={rows:RecordRow[];total?:number;hasMore?:boolean};
type Detail={record:RecordRow|null;related:RecordRow[];relatedTotal?:number|null;relatedMore?:boolean;childrenMore?:boolean;children?:RecordRow[]};
const label=(k:Kind)=>k==="job-titles"?"Job titles":"Organizational units";
function Inspector({profile,session,kind,id,onNavigate,onClose}:{profile:string;session?:string;kind:Kind;id:number;onNavigate:(kind:Kind,id:number)=>void;onClose:()=>void}){
 const detail=useResource(s=>api<Detail>("db/detail",{profile,session,dataset:kind,id:String(id)},s),JSON.stringify([profile,session,kind,id]));
 const d=detail.data;const r=d?.record;
 const ref=useRef<HTMLElement>(null);
 useEffect(()=>{ref.current?.scrollIntoView({block:"start"});},[kind,id]);
 return <section ref={ref} className="panel detail"><div className="toolbar"><div><div className="eyebrow">{kind==="job-titles"?"JOB TITLE":"ORGANIZATIONAL UNIT"}</div><h2>{r?.name??"Record "+id}</h2></div><button onClick={onClose}>Close</button></div>
 {detail.loading&&<p>Loading record…</p>}{detail.error&&<p role="alert" className="error">{detail.error}</p>}{d&&!r&&<p className="empty">Record not found.</p>}
 {r&&<><dl className="context-grid"><div><dt>Created</dt><dd>{dateLabel(r.created_at)}</dd></div><div><dt>Last updated</dt><dd>{dateLabel(r.updated_at)}</dd></div>{kind==="job-titles"?<div><dt>Confirmed</dt><dd>{r.confirmed_at?dateLabel(r.confirmed_at):"Not confirmed"}</dd></div>:<div><dt>Parent unit</dt><dd>{r.parent_id!=null?<button className="link" onClick={()=>onNavigate("units",r.parent_id!)}>{r.parent_name??r.parent_id}</button>:"Root unit"}</dd></div>}</dl>
 <h3>{kind==="job-titles"?"Associated organizational units":"Associated job titles"}{d!.relatedTotal!=null?" · "+d!.relatedTotal:""}</h3>
 {d!.related.length===0?<p className="muted">No explicit associations.</p>:<div className="db-related">{d!.related.map(x=><button className="link" key={x.id} onClick={()=>onNavigate(kind==="job-titles"?"units":"job-titles",x.id)}>{x.name} ↗</button>)}</div>}
 {(d!.relatedMore||(d!.relatedTotal??0)>d!.related.length)&&<p className="muted">Only the first associations are shown.</p>}
 {kind==="units"&&<><h3>Child units</h3><div className="db-related">{d!.children?.length?d!.children.map(x=><button className="link" key={x.id} onClick={()=>onNavigate("units",x.id)}>{x.name} ↗</button>):<small>No child units.</small>}</div>{d!.childrenMore&&<p className="muted">Only the first 50 child units are shown.</p>}</>}
 <details><summary>Technical identifiers</summary><dl className="context-grid"><div><dt>ID</dt><dd>{r.id}</dd></div>{r.customer_id&&<div><dt>Customer ID</dt><dd>{r.customer_id}</dd></div>}{r.category_id!=null&&<div><dt>Category ID</dt><dd>{r.category_id}</dd></div>}{r.is_core_business!=null&&<div><dt>Core business</dt><dd>{r.is_core_business?"Yes":"No"}</dd></div>}</dl></details></>}
 </section>;
}
export function Databases(){
 const profiles=useResource(s=>api<Profile[]>("db/profiles",{},s),"db-profiles");
 const catalog=useResource(s=>api<Catalog>("db/catalog",{},s),"db-catalog");
 const [tenantSearch,setTenantSearch]=useState("");
 const [managed,setManaged]=useState<Managed>();
 const lease=useRef<Managed|undefined>(undefined);
 const connection=useRef<AbortController|undefined>(undefined);
 const [connecting,setConnecting]=useState(false);
 const [connectingSeconds,setConnectingSeconds]=useState(0);
 useEffect(()=>{if(!connecting)return;const start=performance.now();setConnectingSeconds(0);const timer=setInterval(()=>setConnectingSeconds(Math.floor((performance.now()-start)/1000)),250);return()=>clearInterval(timer);},[connecting]);
 const [applicationAcknowledged,setApplicationAcknowledged]=useState(false);
 const [connectError,setConnectError]=useState("");
 const [choice,setChoice]=useState("");
 const [active,setActive]=useState("");
 const [kind,setKind]=useState<Kind>("job-titles");
 const [search,setSearch]=useState("");
 const [query,setQuery]=useState("");
 const [page,setPage]=useState(0);
 const [selected,setSelected]=useState<{kind:Kind;id:number}>();
 const profile=profiles.data?.find(p=>p.id===active);
 const proposed=choice||profiles.data?.[0]?.id||"";
 const isManaged=proposed.startsWith("managed:");
 const selectedTenant=catalog.data?.tenants.find(t=>"managed:"+t.id===proposed);
 const applicationMode=selectedTenant?.authMode==="application-readonly";
 const activeProfile=managed?.id??active;
 const session=managed?.token;
 const tenants=catalog.data?.tenants.filter(t=>t.label.toLowerCase().includes(tenantSearch.toLowerCase())||t.id.toLowerCase().includes(tenantSearch.toLowerCase()))??[];
 async function release(){const s=lease.current;lease.current=undefined;if(s)await tenantAction("disconnect",{session:s.token}).catch(()=>{});}
 useEffect(()=>()=>{connection.current?.abort();void release();},[]);
 const overview=useResource(s=>activeProfile?api<Overview>("db/overview",{profile:activeProfile,session},s):Promise.resolve(undefined),JSON.stringify([activeProfile,session]));
 const ready=!!activeProfile&&overview.data?.readOnly===true&&!overview.error;
 const rows=useResource(s=>ready?api<Page>("db/records",{profile:activeProfile,session,dataset:kind,search:managed?"":query,page:String(page)},s):Promise.resolve(undefined),JSON.stringify([activeProfile,session,ready,kind,managed?"":query,page]));
 function clearRecords(){setActive("");setManaged(undefined);setSelected(undefined);setSearch("");setQuery("");setPage(0);setKind("job-titles");}
 function choose(id:string){setApplicationAcknowledged(false);setChoice(id);clearRecords();setConnectError("");void release();}
 async function connect(){
  if(connecting||(applicationMode&&!applicationAcknowledged))return;
  clearRecords();setConnectError("");setConnecting(true);
  const c=new AbortController();connection.current=c;
  try{
   await release();
   if(c.signal.aborted)return;
   if(isManaged){
    const value=await tenantAction<Managed>("connect",{id:selectedTenant!.id,...(applicationMode?{applicationAcknowledged:"1"}:{})},c.signal);
    setApplicationAcknowledged(false);
    if(c.signal.aborted){await tenantAction("disconnect",{session:value.token}).catch(()=>{});return;}
    lease.current=value;setManaged(value);
   }else setActive(proposed);
   overview.refresh();
  }catch(e){if(!c.signal.aborted)setConnectError(e instanceof Error?e.message:"Connection failed");}
  finally{if(!c.signal.aborted)setConnecting(false);}
 }
 function changeKind(k:Kind){setKind(k);setSearch("");setQuery("");setPage(0);setSelected(undefined);}
 return <section><p className="description">Explore local PostgreSQL or authorized remote tenants. Select a connection, then browse read-only records.</p>
 <div className="panel">
  <div className="toolbar wrap"><label>Tenant <select aria-label="Tenant" disabled={connecting} value={proposed} onChange={e=>choose(e.target.value)}>{!proposed&&<option value="">Select a tenant</option>}{!!profiles.data?.length&&<optgroup label="Configured connections">{profiles.data.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</optgroup>}{!!catalog.data?.tenants.length&&<optgroup label="Managed tenants">{catalog.data.tenants.map(t=><option key={t.id} value={"managed:"+t.id}>{t.label}{t.available?"":" — unavailable"}</option>)}</optgroup>}</select></label><div className="actions"><button className="primary" disabled={!proposed||connecting||(isManaged&&!selectedTenant?.available)||(applicationMode&&!applicationAcknowledged)} onClick={()=>void connect()}>{connecting?"Connecting…":"Connect"}</button>{activeProfile&&<button onClick={()=>{clearRecords();void release();}}>Disconnect</button>}{connecting&&<button onClick={()=>{connection.current?.abort();setConnecting(false);void release();}}>Cancel</button>}</div></div>
  {connecting&&isManaged&&<p role="status" className="muted">Opening authorized SSM connection and verifying TLS · {connectingSeconds}s elapsed</p>}
  {catalog.loading&&<p className="muted">Discovering tenants…</p>}
  {catalog.error&&<p className="error" role="alert">{catalog.error} <button onClick={catalog.refresh}>Retry</button></p>}
  {catalog.data?.enabled&&<div className="tenant-catalog"><div className="toolbar wrap"><input aria-label="Search tenants" placeholder="Search tenants…" value={tenantSearch} onChange={e=>setTenantSearch(e.target.value)}/><small>{tenants.length} tenants</small><button onClick={catalog.refresh}>Refresh catalog</button></div><div className="tenant-list">{tenants.map(t=><button type="button" className={proposed==="managed:"+t.id?"selected":""} key={t.id} disabled={connecting} onClick={()=>choose("managed:"+t.id)}><span>{t.label}</span><small>{t.available?"Available":t.reason??"Unavailable"}</small></button>)}{!tenants.length&&<p className="muted">No matching tenants.</p>}</div></div>}
  {selectedTenant&&<div className="notice" aria-label="Connection requirements"><strong>{applicationMode?"Application credentials · restricted reads":"Dedicated database reader"}</strong><p>{selectedTenant.mode==="platform"?"Platform · existing SSM jump host and NAT route":selectedTenant.mode==="dedicated"?"Dedicated · existing SSM jump host":"Managed transport"} · {selectedTenant.available?"Explicit connection attempt permitted by local policy. TLS and read-only transaction are verified before browsing.":"No approved connection policy. Network checks do not grant database access."}</p>{applicationMode?<><p>Database identity may have write privileges. InfraLens executes only fixed SELECT queries in read-only transactions; this is not database-level least privilege.</p>{selectedTenant.available&&!managed&&<label><input type="checkbox" checked={applicationAcknowledged} disabled={connecting} onChange={e=>setApplicationAcknowledged(e.target.checked)}/> I am authorized to use this tenant's application credential for read-only analysis.</label>}</>:<small>Reader privileges are checked before browsing. No automatic credential fallback or provisioning.</small>}</div>}
  {selectedTenant&&!selectedTenant.available&&<TenantAccessCheck key={selectedTenant.id} tenant={selectedTenant}/>}
  {connectError&&<p className="error" role="alert">{connectError}</p>}
  {profiles.error&&<p role="alert" className="error">{profiles.error}</p>}
  {profiles.data?.length===0&&!catalog.data?.enabled&&!catalog.loading&&<div className="notice"><strong>No tenant provider installed</strong><p>Install your organization’s local tenant provider once, then reopen Explorer. Local PostgreSQL profiles remain supported.</p><small>Credentials remain on the server. No database is queried until you click Connect.</small></div>}
  {managed&&<p className="muted">Managed connection · {managed.label} · {managed.database} · {ready?(managed.authMode==="application-readonly"?"Connected · Restricted reads":"Connected · Read only"):overview.loading?"Checking connection…":"Connection unavailable"}</p>}
  {profile&&<p className="muted">{profile.label} · 127.0.0.1:{profile.port} / {profile.database} · {ready?"Connected · Read only":overview.loading?"Connecting…":"Not connected"}</p>}
  {overview.error&&<p role="alert" className="error">{overview.error}</p>}
 </div>
 {managed&&<AssociationExport key={managed.token} profile={managed.id} session={managed.token} label={managed.label}/>}
 {managed&&<SecurityActivity key={managed.token} profile={managed.id} session={managed.token} onExpired={()=>{clearRecords();void release();setConnectError("Managed session closed or expired. Connect again if needed.");}}/>}
 {ready&&overview.data&&<>{managed?<div className="notice"><strong>Restricted remote session</strong><p>50 records per page · first 1,000 positions · search this page only. Exact counts and background database refresh are disabled. Session: 2 min idle / 15 min maximum; 60 query budget. Previously loaded results are reused from memory for this session and may be stale. Reconnect for a fresh snapshot.</p></div>:<div className="metrics db-metrics"><article><small>ACTIVE JOB TITLES</small><strong>{overview.data.jobTitles?.toLocaleString()??"—"}</strong><small>Updated {dateLabel(overview.data.lastJobTitleUpdate)}</small></article><article><small>ORGANIZATIONAL UNITS</small><strong>{overview.data.units?.toLocaleString()??"—"}</strong><small>Updated {dateLabel(overview.data.lastUnitUpdate)}</small></article></div>}
 <div className="panel"><div className="toolbar wrap"><div className="actions">{(["job-titles","units"] as Kind[]).map(k=><button key={k} aria-pressed={kind===k} onClick={()=>changeKind(k)}>{label(k)}</button>)}</div>{!managed&&<button onClick={()=>{overview.refresh();rows.refresh();}}>Refresh</button>}{managed&&rows.error&&<button onClick={rows.refresh}>Retry page</button>}</div>
 <form className="toolbar wrap" onSubmit={e=>{e.preventDefault();setQuery(search.trim());if(!managed)setPage(0);setSelected(undefined);}}><input aria-label="Search records" placeholder={managed?"Search this page…":"Search "+label(kind).toLowerCase()+"…"} value={search} maxLength={160} onChange={e=>setSearch(e.target.value)}/><div className="actions"><button type="submit">Search</button>{query&&<button type="button" onClick={()=>{setSearch("");setQuery("");if(!managed)setPage(0);setSelected(undefined);}}>Clear</button>}</div></form>
 {rows.error&&<p role="alert" className="error">{rows.error}</p>}{rows.loading&&<p className="muted">Loading {label(kind).toLowerCase()}…</p>}
 {rows.data&&<><div className="table-scroll"><table><thead><tr><th>Name</th>{kind==="units"&&<th>Parent unit</th>}<th>{kind==="job-titles"?"Units":"Job titles"}</th><th>{kind==="job-titles"?"Status":"Type"}</th><th>Last updated</th></tr></thead><tbody>{rows.data.rows.filter(r=>!managed||r.name.toLowerCase().includes(query.toLowerCase())).map(r=><tr key={r.id} className={selected?.kind===kind&&selected.id===r.id?"selected":""}><td><button className="link" onClick={()=>setSelected({kind,id:r.id})}>{r.name}</button></td>{kind==="units"&&<td>{r.parent_name??"Root"}</td>}<td>{r.related_count??"—"}</td><td>{kind==="job-titles"?r.confirmed_at?"Confirmed":"Not confirmed":r.is_core_business?"Core business":"Unit"}</td><td>{dateLabel(r.updated_at)}</td></tr>)}</tbody></table></div>{!rows.data.rows.some(r=>!managed||r.name.toLowerCase().includes(query.toLowerCase()))&&<p className="empty">No records found.</p>}<div className="toolbar"><small>{managed?"Bounded page · "+rows.data.rows.filter(r=>r.name.toLowerCase().includes(query.toLowerCase())).length+" shown":(rows.data.total??0).toLocaleString()+" matching records"} · page {page+1}</small><div className="actions"><button disabled={page===0} onClick={()=>{setPage(n=>n-1);setSelected(undefined);}}>Previous</button><button disabled={rows.loading||(managed?!(rows.data.hasMore??((page+1)*50<(rows.data.total??0)))||page>=19:(page+1)*50>=(rows.data.total??0)||page>=10000)} onClick={()=>{setPage(n=>n+1);setSelected(undefined);}}>Next</button></div></div></>}
 </div>{selected&&<Inspector key={selected.kind+":"+selected.id} profile={activeProfile} session={session} kind={selected.kind} id={selected.id} onNavigate={(kind,id)=>{setKind(kind);setSearch("");setQuery("");setPage(0);setSelected({kind,id});}} onClose={()=>setSelected(undefined)}/>}</>}
 </section>;
}

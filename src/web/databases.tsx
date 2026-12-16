import {useState,useEffect,useRef} from "react";
import {api,dateLabel,tenantAction} from "./api";
import {TenantAccessCheck} from "./tenant-access-check";
import {useResource} from "./useResource";
import {SecurityActivity} from "./security-activity";
import {AssociationExport} from "./association-export";
import {SkillEngineWorkspace,type SkillCatalog} from "./skill-engine";
import {OrganizationWorkspace} from "./organization-workspace";
type Profile={kind?:"skill-engine";id:string;label:string;port:number;database:string;sslmode:string};
type Kind="job-titles"|"units";
type AuthMode="reader"|"application-readonly";
type Tenant={id:string;label:string;available:boolean;reason?:string;mode?:"platform"|"dedicated";authMode?:AuthMode};
type Catalog={enabled:boolean;tenants:Tenant[]};
type Managed={id:string;label:string;token:string;database:string;authMode?:AuthMode};
type RecordRow={id:number;name:string;customer_id?:string;parent_id?:number;parent_name?:string;category_id?:number;is_core_business?:boolean;created_at?:string;updated_at?:string;confirmed_at?:string;related_count?:number};
type Overview={tables?:SkillCatalog["tables"];database:string;readOnly:boolean;jobTitles?:number;units?:number;lastJobTitleUpdate?:string;lastUnitUpdate?:string};
type Page={rows:RecordRow[];total?:number;hasMore?:boolean};
type Detail={record:RecordRow|null;related:RecordRow[];relatedTotal?:number|null;relatedMore?:boolean;childrenMore?:boolean;children?:RecordRow[]};
const label=(k:Kind)=>k==="job-titles"?"Job titles":"Organizational units";
function Inspector({profile,session,kind,id,onNavigate,onClose}:{profile:string;session?:string;kind:Kind;id:number;onNavigate:(kind:Kind,id:number)=>void;onClose:()=>void}){
 const detail=useResource(s=>api<Detail>("db/detail",{profile,session,dataset:kind,id:String(id)},s),JSON.stringify([profile,session,kind,id]));
 const d=detail.data;const r=d?.record;
 const ref=useRef<HTMLElement>(null);
 useEffect(()=>{if(window.matchMedia("(max-width: 1050px)").matches)ref.current?.scrollIntoView({block:"start",behavior:"instant"});},[kind,id]);
 return <section ref={ref} className="panel detail db-inspector" aria-label="Record details"><div className="toolbar"><div><div className="eyebrow">{kind==="job-titles"?"JOB TITLE":"ORGANIZATIONAL UNIT"}</div><h2>{r?.name??"Record "+id}</h2></div><button onClick={onClose}>Close</button></div>
 {detail.loading&&<p>Loading record…</p>}{detail.error&&<p role="alert" className="error">{detail.error}</p>}{d&&!r&&<p className="empty">Record not found.</p>}
 {r&&<>{kind==="job-titles"?<p className="db-record-status">{r.confirmed_at?"Confirmed":"Not confirmed"}</p>:<div className="db-parent"><small>Parent unit</small>{r.parent_id!=null?<button className="link" onClick={()=>onNavigate("units",r.parent_id!)}>{r.parent_name??r.parent_id} ↗</button>:<span>Root unit</span>}</div>}
 <h3>{kind==="job-titles"?"Associated organizational units":"Associated job titles"}{d!.relatedTotal!=null?" · "+d!.relatedTotal:""}</h3>
 {d!.related.length===0?<p className="muted">No explicit associations.</p>:<div className="db-related">{d!.related.map(x=><button className="link" key={x.id} onClick={()=>onNavigate(kind==="job-titles"?"units":"job-titles",x.id)}>{x.name} ↗</button>)}</div>}
 {(d!.relatedMore||(d!.relatedTotal??0)>d!.related.length)&&<p className="muted">Only the first associations are shown.</p>}
 {kind==="units"&&<><h3>Child units</h3><div className="db-related">{d!.children?.length?d!.children.map(x=><button className="link" key={x.id} onClick={()=>onNavigate("units",x.id)}>{x.name} ↗</button>):<small>No child units.</small>}</div>{d!.childrenMore&&<p className="muted">Only the first 50 child units are shown.</p>}</>}
 <details><summary>Record metadata</summary><dl className="context-grid"><div><dt>Created</dt><dd>{dateLabel(r.created_at)}</dd></div><div><dt>Last updated</dt><dd>{dateLabel(r.updated_at)}</dd></div>{kind==="job-titles"&&r.confirmed_at&&<div><dt>Confirmed</dt><dd>{dateLabel(r.confirmed_at)}</dd></div>}<div><dt>ID</dt><dd>{r.id}</dd></div>{r.customer_id&&<div><dt>Customer ID</dt><dd>{r.customer_id}</dd></div>}{r.category_id!=null&&<div><dt>Category ID</dt><dd>{r.category_id}</dd></div>}{r.is_core_business!=null&&<div><dt>Core business</dt><dd>{r.is_core_business?"Yes":"No"}</dd></div>}</dl></details></>}
 </section>;
}
export function Databases(){
 const profiles=useResource(s=>api<Profile[]>("db/profiles",{},s),"db-profiles");
 const forceCatalog=useRef(false);
 const catalog=useResource(s=>{const refresh=forceCatalog.current;forceCatalog.current=false;return api<Catalog>("db/catalog",refresh?{refresh:"1"}:{},s);},"db-catalog");
 const refreshCatalog=()=>{forceCatalog.current=true;catalog.refresh();};
 const [pickerOpen,setPickerOpen]=useState(false);
 const [workspace,setWorkspace]=useState<"quick"|"organization">("quick");
 const [indexBusy,setIndexBusy]=useState(false),[exportBusy,setExportBusy]=useState(false);
 const workBusy=indexBusy||exportBusy;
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
 const proposed=choice||profiles.data?.[0]?.id||"";
 const isManaged=proposed.startsWith("managed:");
 const selectedTenant=catalog.data?.tenants.find(t=>"managed:"+t.id===proposed);
 const applicationMode=selectedTenant?.authMode==="application-readonly";
 const activeProfile=managed?.id??active;
 const session=managed?.token;
 const skillActive=!managed&&profiles.data?.find(p=>p.id===activeProfile)?.kind==="skill-engine";
 const tenants=(catalog.data?.tenants.filter(t=>t.label.toLowerCase().includes(tenantSearch.toLowerCase())||t.id.toLowerCase().includes(tenantSearch.toLowerCase()))??[]).slice().sort((a,b)=>Number(b.available)-Number(a.available)||a.label.localeCompare(b.label));
 const chosenLocal=profiles.data?.find(p=>p.id===proposed);
 const chosenLabel=selectedTenant?.label??chosenLocal?.label??"Select a tenant";
 const activeChoice=managed?"managed:"+managed.id:active;
 const activeLabel=managed?.label??profiles.data?.find(p=>p.id===active)?.label;
 const switching=!!activeProfile&&proposed!==activeChoice;
 const canConnect=!!proposed&&(!isManaged||!!selectedTenant?.available)&&(!applicationMode||applicationAcknowledged);
 const showPicker=!activeProfile||pickerOpen;
 const releasePending=useRef<Promise<unknown>|undefined>(undefined);
 async function release(){const s=lease.current;lease.current=undefined;if(s)releasePending.current=tenantAction("disconnect",{session:s.token}).catch(()=>{});await releasePending.current;}
 useEffect(()=>()=>{connection.current?.abort();void release();},[]);
 const overview=useResource(s=>activeProfile?api<Overview>(skillActive?"db/skill-catalog":"db/overview",{profile:activeProfile,session},s):Promise.resolve(undefined),JSON.stringify([activeProfile,session,skillActive]));
 const ready=!!activeProfile&&overview.data?.readOnly===true&&!overview.error;
 const rows=useResource(s=>ready&&!skillActive&&workspace==="quick"?api<Page>("db/records",{profile:activeProfile,session,dataset:kind,search:managed?"":query,page:String(page)},s):Promise.resolve(undefined),JSON.stringify([activeProfile,session,ready,skillActive,workspace,kind,managed?"":query,page]));
 function clearRecords(){setIndexBusy(false);setExportBusy(false);setWorkspace("quick");setPickerOpen(false);setActive("");setManaged(undefined);setSelected(undefined);setSearch("");setQuery("");setPage(0);setKind("job-titles");}
 function choose(id:string){if(workBusy||connecting)return;setApplicationAcknowledged(false);setChoice(id);setConnectError("");if(!activeProfile)clearRecords();}
 function togglePicker(){if(pickerOpen){if(activeProfile)setChoice(activeChoice);setApplicationAcknowledged(false);setPickerOpen(false);}else{setTenantSearch("");setPickerOpen(true);}}
 async function connect(){
  if(connecting||workBusy||!canConnect)return;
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
 const shownRows=rows.data?.rows.filter(r=>!managed||r.name.toLowerCase().includes(query.toLowerCase()))??[];
 return <section className="db-workspace">
 <div className="panel db-connection-panel">
  <div className="db-connection-head">
   <div className="db-identity"><span className="db-kicker">{activeProfile?(managed?"TENANT":"LOCAL DATABASE"):isManaged?"TENANT":"LOCAL DATABASE"}</span><strong>{activeLabel??chosenLabel}</strong><span className="db-connection-caption">{activeProfile?(ready?"Connected · "+(managed?.authMode==="application-readonly"?"Restricted reads":"Read only"):"Verifying connection…"):connecting?"Connecting…":selectedTenant?.available||chosenLocal?"Ready to connect":selectedTenant?"Unavailable":"Choose a connection"}</span></div>
   <div className="actions db-connection-actions">
    {activeProfile?<><button disabled={workBusy} aria-expanded={showPicker} onClick={togglePicker}>{showPicker?"Cancel switch":"Switch tenant"}</button><button disabled={workBusy} onClick={()=>{setChoice(activeChoice);clearRecords();void release();}}>Disconnect</button></>:<button className="primary" disabled={!canConnect||connecting||workBusy} onClick={()=>void connect()}>{connecting?"Connecting…":"Connect"}</button>}
    {connecting&&<button onClick={()=>{connection.current?.abort();setConnecting(false);void release();}}>Cancel</button>}
   </div>
  </div>
  {connecting&&isManaged&&<p role="status" className="db-progress">Opening authorized SSM connection and verifying TLS · {connectingSeconds}s elapsed</p>}
  {showPicker&&<div className="db-picker">
   {!!profiles.data?.length&&<label className="db-local-picker">Local databases <select aria-label="Tenant" disabled={connecting} value={isManaged?"":proposed} onChange={e=>choose(e.target.value)}>{isManaged&&<option value="">Select local connection</option>}{profiles.data.map(p=><option key={p.id} value={p.id}>{p.label}{p.kind==="skill-engine"?" · "+p.database+" : "+p.port:""}</option>)}</select></label>}
   {catalog.loading&&<p className="muted">Discovering tenants…</p>}
   {catalog.error&&<p className="error" role="alert">{catalog.error} <button onClick={refreshCatalog}>Retry</button></p>}
   {catalog.data?.enabled&&<div className="tenant-catalog"><small>MANAGED TENANTS</small><div className="db-picker-tools"><input aria-label="Search tenants" placeholder="Find a tenant…" value={tenantSearch} onChange={e=>setTenantSearch(e.target.value)}/><small>{tenants.length} tenants</small><button onClick={refreshCatalog} disabled={catalog.loading||connecting}>Refresh catalog</button></div><div className="tenant-list">{tenants.map(t=><button type="button" aria-pressed={proposed==="managed:"+t.id} className={proposed==="managed:"+t.id?"selected":""} key={t.id} disabled={connecting} onClick={()=>choose("managed:"+t.id)}><span>{t.label}</span><small className={t.available?"good":"muted"}>{t.available?"Available":t.reason??"Unavailable"}</small></button>)}{!tenants.length&&<p className="empty">No matching tenants.</p>}</div></div>}
   {selectedTenant&&(!activeProfile||switching)&&<div className="db-requirements" aria-label="Connection requirements"><strong>{applicationMode?"Application credentials · restricted reads":"Dedicated database reader"}</strong>{applicationMode?<><p>Database identity may have write privileges. InfraLens executes only fixed SELECT queries in read-only transactions; this is not database-level least privilege.</p>{selectedTenant.available&&<label className="db-ack"><input type="checkbox" checked={applicationAcknowledged} disabled={connecting} onChange={e=>setApplicationAcknowledged(e.target.checked)}/> I am authorized to use this tenant's application credential for read-only analysis.</label>}</>:<small>Reader privileges are checked before browsing. No automatic credential fallback or provisioning.</small>}<details><summary>Connection details</summary><p>{selectedTenant.mode==="platform"?"Platform · existing SSM jump host and NAT route":selectedTenant.mode==="dedicated"?"Dedicated · existing SSM jump host":"Managed transport"} · {selectedTenant.available?"TLS and read-only transaction are verified before browsing.":"No approved connection policy. Network checks do not grant database access."}</p></details></div>}
   {selectedTenant&&!selectedTenant.available&&!activeProfile&&<details className="db-diagnostics"><summary>Access diagnostics</summary><TenantAccessCheck key={selectedTenant.id} tenant={selectedTenant}/></details>}
   {switching&&<div className="org-switch-confirm"><div><strong>Switch to {chosenLabel}?</strong><small>The current connection stays open until you confirm. Switching clears its session cache.</small></div><button className="primary" disabled={!canConnect||workBusy||connecting} onClick={()=>void connect()}>Confirm switch</button></div>}
   {profiles.error&&<p role="alert" className="error">{profiles.error}</p>}
   {profiles.data?.length===0&&!catalog.data?.enabled&&!catalog.loading&&<div className="notice"><strong>No tenant provider installed</strong><p>Install your organization’s local tenant provider once, then reopen Explorer. Local PostgreSQL profiles remain supported.</p></div>}
  </div>}
  {connectError&&<p className="error" role="alert">{connectError}</p>}
  {overview.error&&<p role="alert" className="error">{overview.error} <button onClick={overview.refresh}>Retry</button></p>}
  {managed?.authMode==="application-readonly"&&<p className="db-inline-warning">Restricted reads · Application credential may have database write privileges.</p>}
 </div>
 {!activeProfile&&!connecting&&<div className="db-empty-state"><h2>Explore a database</h2><p>Select a local database or a managed tenant. No records are read before you connect.</p></div>}
 {ready&&skillActive&&overview.data?.tables&&<SkillEngineWorkspace key={activeProfile} profile={activeProfile} catalog={{database:overview.data.database,readOnly:overview.data.readOnly,tables:overview.data.tables}} onRefresh={overview.refresh}/>}
 {ready&&!skillActive&&overview.data&&<>
  {!managed&&<div className="metrics db-metrics"><article><small>ACTIVE JOB TITLES</small><strong>{overview.data.jobTitles?.toLocaleString()??"—"}</strong><small>Updated {dateLabel(overview.data.lastJobTitleUpdate)}</small></article><article><small>ORGANIZATIONAL UNITS</small><strong>{overview.data.units?.toLocaleString()??"—"}</strong><small>Updated {dateLabel(overview.data.lastUnitUpdate)}</small></article></div>}
  {managed&&<div className="org-workspace-toolbar"><div className="actions"><button aria-pressed={workspace==="quick"} disabled={workBusy} onClick={()=>setWorkspace("quick")}>Quick browse</button><button className="org-workspace-choice" aria-pressed={workspace==="organization"} disabled={workBusy} onClick={()=>setWorkspace("organization")}>Organization explorer</button></div><AssociationExport key={managed.token} profile={managed.id} session={managed.token} label={managed.label} disabled={indexBusy} onBusyChange={setExportBusy}/></div>}
  {managed&&<div hidden={workspace!=="organization"}><OrganizationWorkspace key={managed.token} profile={managed.id} session={managed.token} disabled={exportBusy} onBusyChange={setIndexBusy}/></div>}
  {workspace==="quick"&&<div className={"db-record-layout"+(selected?" has-inspector":"")}>
   <section className="panel db-records" aria-label="Tenant records">
    <div className="db-record-toolbar"><div className="actions db-tabs" aria-label="Dataset">{(["job-titles","units"] as Kind[]).map(k=><button key={k} aria-pressed={kind===k} onClick={()=>changeKind(k)}>{label(k)}</button>)}</div>{!managed&&<button onClick={()=>{overview.refresh();rows.refresh();}}>Refresh</button>}{managed&&rows.error&&<button onClick={rows.refresh}>Retry page</button>}</div>
    <form className="db-search" onSubmit={e=>{e.preventDefault();setQuery(search.trim());if(!managed)setPage(0);setSelected(undefined);}}><input aria-label="Search records" placeholder={managed?"Search this page…":"Search "+label(kind).toLowerCase()+"…"} value={search} maxLength={160} onChange={e=>{setSearch(e.target.value);if(managed){setQuery(e.target.value);setSelected(undefined);}}}/>{!managed&&<button type="submit">Search</button>}{(search||query)&&<button type="button" onClick={()=>{setSearch("");setQuery("");if(!managed)setPage(0);setSelected(undefined);}}>Clear</button>}</form>
    {rows.error&&<p role="alert" className="error">{rows.error}</p>}{rows.loading&&<p role="status" className="muted">Loading {label(kind).toLowerCase()}…</p>}
    {rows.data&&<><div className="table-scroll db-table"><table><thead><tr><th>Name</th>{!managed&&kind==="units"&&<th>Parent unit</th>}{!managed&&<th>{kind==="job-titles"?"Units":"Job titles"}</th>}<th>{kind==="job-titles"?"Status":"Type"}</th><th className="db-date">Last updated</th></tr></thead><tbody>{shownRows.map(r=><tr key={r.id} className={selected?.kind===kind&&selected.id===r.id?"selected":""}><td><button className="link" onClick={()=>setSelected({kind,id:r.id})}>{r.name}</button></td>{!managed&&kind==="units"&&<td>{r.parent_name??(r.parent_id!=null?"Parent #"+r.parent_id:"Root")}</td>}{!managed&&<td>{r.related_count??"—"}</td>}<td><span className={"db-record-status"+(kind==="job-titles"&&r.confirmed_at?" good":"")}>{kind==="job-titles"?r.confirmed_at?"Confirmed":"Not confirmed":r.is_core_business?"Core business":"Unit"}</span></td><td className="db-date">{dateLabel(r.updated_at)}</td></tr>)}</tbody></table></div>{!shownRows.length&&<p className="empty">{query&&managed?"No matches on this page.":"No records found."}</p>}<div className="db-pagination"><small>{managed?shownRows.length+" of "+rows.data.rows.length+" loaded · page "+(page+1):(rows.data.total??0).toLocaleString()+" matching records · page "+(page+1)}</small><div className="actions"><button disabled={page===0||rows.loading} onClick={()=>{setPage(n=>n-1);setSelected(undefined);}}>Previous</button><button disabled={rows.loading||(managed?!(rows.data.hasMore??((page+1)*50<(rows.data.total??0)))||page>=19:(page+1)*50>=(rows.data.total??0)||page>=10000)} onClick={()=>{setPage(n=>n+1);setSelected(undefined);}}>Next</button></div></div></>}
    {managed&&<details className="db-read-limits"><summary>Browsing limits &amp; cache</summary><p>50 records per page · first 1,000 positions · search this page only. No exact counts or background database refresh. Session: 2 min idle / 15 min maximum; 60 query budget. Cached results may be stale; reconnect for a fresh read.</p></details>}
   </section>
   {selected&&<Inspector key={selected.kind+":"+selected.id} profile={activeProfile} session={session} kind={selected.kind} id={selected.id} onNavigate={(kind,id)=>{setKind(kind);setSearch("");setQuery("");setPage(0);setSelected({kind,id});}} onClose={()=>setSelected(undefined)}/>}
  </div>}
 </>}
 {managed&&<SecurityActivity key={managed.token} profile={managed.id} session={managed.token} onExpired={()=>{clearRecords();void release();setConnectError("Managed session closed or expired. Connect again if needed.");}}/>}
 </section>;
}

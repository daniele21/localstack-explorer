import {useState,useEffect,useRef} from "react";
import {api,dateLabel} from "./api";
import {useResource} from "./useResource";
type Profile={id:string;label:string;port:number;database:string;sslmode:string};
type Kind="job-titles"|"units";
type RecordRow={id:number;name:string;customer_id?:string;parent_id?:number;parent_name?:string;category_id?:number;is_core_business?:boolean;created_at?:string;updated_at?:string;confirmed_at?:string;related_count?:number};
type Overview={database:string;readOnly:boolean;jobTitles:number;units:number;lastJobTitleUpdate?:string;lastUnitUpdate?:string};
type Page={rows:RecordRow[];total:number};
type Detail={record:RecordRow|null;related:RecordRow[];relatedTotal:number;children?:RecordRow[]};
const label=(k:Kind)=>k==="job-titles"?"Job titles":"Organizational units";
function Inspector({profile,kind,id,onNavigate,onClose}:{profile:string;kind:Kind;id:number;onNavigate:(kind:Kind,id:number)=>void;onClose:()=>void}){
 const detail=useResource(s=>api<Detail>("db/detail",{profile,dataset:kind,id:String(id)},s),JSON.stringify([profile,kind,id]));
 const d=detail.data;const r=d?.record;
 const ref=useRef<HTMLElement>(null);
 useEffect(()=>ref.current?.scrollIntoView({block:"start"}),[kind,id]);
 return <section ref={ref} className="panel detail"><div className="toolbar"><div><div className="eyebrow">{kind==="job-titles"?"JOB TITLE":"ORGANIZATIONAL UNIT"}</div><h2>{r?.name??"Record "+id}</h2></div><button onClick={onClose}>Close</button></div>
 {detail.loading&&<p>Loading record…</p>}{detail.error&&<p role="alert" className="error">{detail.error}</p>}{d&&!r&&<p className="empty">Record not found.</p>}
 {r&&<><dl className="context-grid"><div><dt>Created</dt><dd>{dateLabel(r.created_at)}</dd></div><div><dt>Last updated</dt><dd>{dateLabel(r.updated_at)}</dd></div>{kind==="job-titles"?<div><dt>Confirmed</dt><dd>{r.confirmed_at?dateLabel(r.confirmed_at):"Not confirmed"}</dd></div>:<div><dt>Parent unit</dt><dd>{r.parent_id!=null?<button className="link" onClick={()=>onNavigate("units",r.parent_id!)}>{r.parent_name??r.parent_id}</button>:"Root unit"}</dd></div>}</dl>
 <h3>{kind==="job-titles"?"Associated organizational units":"Associated job titles"} · {d!.relatedTotal}</h3>
 {d!.related.length===0?<p className="muted">No explicit associations.</p>:<div className="db-related">{d!.related.map(x=><button className="link" key={x.id} onClick={()=>onNavigate(kind==="job-titles"?"units":"job-titles",x.id)}>{x.name} ↗</button>)}</div>}
 {d!.relatedTotal>d!.related.length&&<p className="muted">First 200 associations shown.</p>}
 {kind==="units"&&<><h3>Child units</h3><div className="db-related">{d!.children?.length?d!.children.map(x=><button className="link" key={x.id} onClick={()=>onNavigate("units",x.id)}>{x.name} ↗</button>):<small>No child units.</small>}</div></>}
 <details><summary>Technical identifiers</summary><dl className="context-grid"><div><dt>ID</dt><dd>{r.id}</dd></div>{r.customer_id&&<div><dt>Customer ID</dt><dd>{r.customer_id}</dd></div>}{r.category_id!=null&&<div><dt>Category ID</dt><dd>{r.category_id}</dd></div>}{r.is_core_business!=null&&<div><dt>Core business</dt><dd>{r.is_core_business?"Yes":"No"}</dd></div>}</dl></details></>}
 </section>;
}
export function Databases(){
 const profiles=useResource(s=>api<Profile[]>("db/profiles",{},s),"db-profiles");
 const [choice,setChoice]=useState("");
 const [active,setActive]=useState("");
 const [kind,setKind]=useState<Kind>("job-titles");
 const [search,setSearch]=useState("");
 const [query,setQuery]=useState("");
 const [page,setPage]=useState(0);
 const [selected,setSelected]=useState<{kind:Kind;id:number}>();
 const profile=profiles.data?.find(p=>p.id===active);
 const proposed=choice||profiles.data?.[0]?.id||"";
 const overview=useResource(s=>active?api<Overview>("db/overview",{profile:active},s):Promise.resolve(undefined),active);
 const ready=!!active&&overview.data?.readOnly===true&&!overview.error;
 const rows=useResource(s=>ready?api<Page>("db/records",{profile:active,dataset:kind,search:query,page:String(page)},s):Promise.resolve(undefined),JSON.stringify([active,ready,kind,query,page]));
 function connect(){setActive(proposed);setSelected(undefined);setSearch("");setQuery("");setPage(0);setKind("job-titles");overview.refresh();}
 function changeKind(k:Kind){setKind(k);setSearch("");setQuery("");setPage(0);setSelected(undefined);}
 return <section><p className="description">Inspect tenant data through an explicitly configured local PostgreSQL connection. No SQL editor or write operations.</p>
 <div className="panel">
  <div className="toolbar wrap"><label>Tenant <select aria-label="Tenant" value={proposed} onChange={e=>{setChoice(e.target.value);setActive("");setSelected(undefined);}}>{!profiles.data?.length&&<option value="">No connections configured</option>}{profiles.data?.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label><div className="actions"><button className="primary" disabled={!proposed} onClick={connect}>Connect</button>{active&&<button onClick={()=>{setActive("");setSelected(undefined);}}>Disconnect</button>}</div></div>
  {profiles.error&&<p role="alert" className="error">{profiles.error}</p>}
  {profiles.data?.length===0&&<div className="notice"><strong>Add a local database connection</strong><p>Start Explorer with EXPLORER_DATABASE_URL and EXPLORER_TENANT set. For multiple connections, use EXPLORER_DATABASES_JSON. For remote databases, open your authorized local tunnel first.</p><small>Credentials remain on the server. No database is queried until you click Connect.</small></div>}
  {profile&&<p className="muted">{profile.label} · 127.0.0.1:{profile.port} / {profile.database} · {ready?"Connected · Read only":overview.loading?"Connecting…":"Not connected"}</p>}
  {overview.error&&<p role="alert" className="error">{overview.error}</p>}
 </div>
 {ready&&overview.data&&<><div className="metrics db-metrics"><article><small>ACTIVE JOB TITLES</small><strong>{overview.data.jobTitles.toLocaleString()}</strong><small>Updated {dateLabel(overview.data.lastJobTitleUpdate)}</small></article><article><small>ORGANIZATIONAL UNITS</small><strong>{overview.data.units.toLocaleString()}</strong><small>Updated {dateLabel(overview.data.lastUnitUpdate)}</small></article></div>
 <div className="panel"><div className="toolbar wrap"><div className="actions">{(["job-titles","units"] as Kind[]).map(k=><button key={k} aria-pressed={kind===k} onClick={()=>changeKind(k)}>{label(k)}</button>)}</div><button onClick={()=>{overview.refresh();rows.refresh();}}>Refresh</button></div>
 <form className="toolbar wrap" onSubmit={e=>{e.preventDefault();setQuery(search.trim());setPage(0);setSelected(undefined);}}><input aria-label="Search records" placeholder={"Search "+label(kind).toLowerCase()+"…"} value={search} maxLength={160} onChange={e=>setSearch(e.target.value)}/><div className="actions"><button type="submit">Search</button>{query&&<button type="button" onClick={()=>{setSearch("");setQuery("");setPage(0);setSelected(undefined);}}>Clear</button>}</div></form>
 {rows.error&&<p role="alert" className="error">{rows.error}</p>}{rows.loading&&<p className="muted">Loading {label(kind).toLowerCase()}…</p>}
 {rows.data&&<><div className="table-scroll"><table><thead><tr><th>Name</th>{kind==="units"&&<th>Parent unit</th>}<th>{kind==="job-titles"?"Units":"Job titles"}</th><th>{kind==="job-titles"?"Status":"Type"}</th><th>Last updated</th></tr></thead><tbody>{rows.data.rows.map(r=><tr key={r.id} className={selected?.kind===kind&&selected.id===r.id?"selected":""}><td><button className="link" onClick={()=>setSelected({kind,id:r.id})}>{r.name}</button></td>{kind==="units"&&<td>{r.parent_name??"Root"}</td>}<td>{r.related_count??"—"}</td><td>{kind==="job-titles"?r.confirmed_at?"Confirmed":"Not confirmed":r.is_core_business?"Core business":"Unit"}</td><td>{dateLabel(r.updated_at)}</td></tr>)}</tbody></table></div>{!rows.data.rows.length&&<p className="empty">No records found.</p>}<div className="toolbar"><small>{rows.data.total.toLocaleString()} matching records · page {page+1}</small><div className="actions"><button disabled={page===0} onClick={()=>{setPage(n=>n-1);setSelected(undefined);}}>Previous</button><button disabled={(page+1)*50>=rows.data.total||page>=10000} onClick={()=>{setPage(n=>n+1);setSelected(undefined);}}>Next</button></div></div></>}
 </div>{selected&&<Inspector key={selected.kind+":"+selected.id} profile={active} kind={selected.kind} id={selected.id} onNavigate={(kind,id)=>setSelected({kind,id})} onClose={()=>setSelected(undefined)}/>}</>}
 </section>;
}

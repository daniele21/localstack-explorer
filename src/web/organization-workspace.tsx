import {useEffect,useMemo,useRef,useState} from "react";
import {apiUrl} from "./api";
import {emptyOrganization,organizationIndex,relationCount,type OrganizationData,type OrgUnit,type OrgJob,type OrgAssociation} from "./organization-model";
type View="overview"|"organization"|"jobs"|"associations";
type Selection={kind:"unit"|"job";id:number};
type Page={rows:unknown[];hasMore:boolean;next?:{after:string;afterJob?:string}};
const specs=[{key:"units",dataset:"units",max:5000},{key:"jobs",dataset:"job-titles",max:5000},{key:"associations",dataset:"associations",max:20000}] as const;
const views:{id:View;name:string}[]=[{id:"overview",name:"Overview"},{id:"organization",name:"Organization"},{id:"jobs",name:"Job titles"},{id:"associations",name:"Associations"}];
const displayCount=(n:number,complete:boolean)=>complete?n.toLocaleString():n.toLocaleString()+" loaded";
export function OrganizationWorkspace({profile,session,disabled=false,onBusyChange}:{profile:string;session:string;disabled?:boolean;onBusyChange?:(busy:boolean)=>void}){
 const [data,setData]=useState<OrganizationData>(emptyOrganization);
 const state=useRef(data);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 const abort=useRef<AbortController|undefined>(undefined);
 const [view,setView]=useState<View>("overview"),[query,setQuery]=useState(""),[page,setPage]=useState(0);
 const [mode,setMode]=useState<"tree"|"chart">("tree"),[focus,setFocus]=useState<number>(),[expanded,setExpanded]=useState<Set<number>>(new Set());
 const [roleFilter,setRoleFilter]=useState("all"),[order,setOrder]=useState("units"),[associationMode,setAssociationMode]=useState<"table"|"matrix">("table");
 const [selection,setSelection]=useState<Selection>(),[history,setHistory]=useState<Selection[]>([]);
 const [detailPage,setDetailPage]=useState(0);
 const index=useMemo(()=>organizationIndex(data),[data]);
 const complete=data.complete.units&&data.complete.jobs&&data.complete.associations;
 useEffect(()=>()=>{abort.current?.abort();},[]);
 async function load(){
  if(abort.current||complete||disabled)return;
  const c=new AbortController();abort.current=c;setBusy(true);onBusyChange?.(true);setError("");setMessage("Loading organization…");
  try{
   for(const spec of specs){
    if(state.current.complete[spec.key])continue;
    let current=state.current[spec.key];let last=current.at(-1);
    let cursor:Page["next"]=last?("unitId" in last?{after:String(last.unitId),afterJob:String(last.jobId)}:{after:String(last.id)}):undefined;
    while(current.length<spec.max){
     c.signal.throwIfAborted();
     setMessage("Reading "+spec.dataset+" · "+current.length.toLocaleString()+" loaded");
     const r=await fetch(apiUrl("db/organization-page",{profile,session,dataset:spec.dataset,...cursor}),{signal:c.signal,cache:"no-store",headers:{"X-Explorer-Intent":"organization-index"}});
     const result=await r.json();if(!r.ok)throw Error(result.error??"Organization load failed");
     const p=result as Page;
     if(!Array.isArray(p.rows)||p.rows.length>500||typeof p.hasMore!=="boolean"||(p.hasMore&&(!p.rows.length||!p.next||p.next.after===cursor?.after&&p.next.afterJob===cursor?.afterJob)))throw Error("Invalid organization page");
     c.signal.throwIfAborted();
     const next={...state.current,[spec.key]:[...current,...p.rows],complete:{...state.current.complete,[spec.key]:!p.hasMore}} as OrganizationData;
     state.current=next;setData(next);current=next[spec.key];
     if(!p.hasMore)break;
     cursor=p.next;
    }
   }
   setMessage(state.current.complete.units&&state.current.complete.jobs&&state.current.complete.associations?"Organization index ready":"Safety limit reached · partial coverage");
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Load failed");}
  finally{if(abort.current===c){abort.current=undefined;setBusy(false);onBusyChange?.(false);}}
 }
 function cancel(){abort.current?.abort();abort.current=undefined;setBusy(false);onBusyChange?.(false);setMessage("Load paused · acquired data retained");}
 function switchView(v:View){setView(v);setQuery("");setPage(0);}
 function select(kind:Selection["kind"],id:number){if(selection?.kind===kind&&selection.id===id)return;if(selection)setHistory(h=>[...h.slice(-49),selection]);setSelection({kind,id});setDetailPage(0);}
 function back(){const previous=history.at(-1);setHistory(h=>h.slice(0,-1));setSelection(previous);setDetailPage(0);}
 function toggle(id:number){setExpanded(old=>{const n=new Set(old);if(n.has(id))n.delete(id);else n.add(id);return n;});setPage(0);}
 function focusUnit(id:number){setFocus(id);select("unit",id);setPage(0);}
 const term=query.trim().toLowerCase();
 const roles=[...index.jobs.values()].filter(j=>j.name.toLowerCase().includes(term)).filter(j=>{const n=index.count(j.id,"job");return roleFilter==="all"||roleFilter==="multi"&&n>1||data.complete.associations&&(roleFilter==="single"&&n===1||roleFilter==="none"&&n===0);}).sort((a,b)=>(order==="units"?index.count(b.id,"job")-index.count(a.id,"job"):0)||a.name.localeCompare(b.name)||a.id-b.id);
 const treeRows=term?[...index.units.values()].filter(u=>u.name.toLowerCase().includes(term)).map(u=>({id:u.id,depth:0})):[...index.visible(expanded),...index.visible(expanded,true)];
 const pairs=index.pairs.filter(a=>(a.unit+" "+a.job).toLowerCase().includes(term));
 const focused=focus===undefined?undefined:index.units.get(focus);
 const childIds=focus===undefined?index.roots:index.children.get(focus)??[];
 const selectedIds=selection?[...(selection.kind==="unit"?index.rolesByUnit:index.unitsByRole).get(selection.id)??[]].sort((a,b)=>index.name(a,selection.kind==="unit"?"job":"unit").localeCompare(index.name(b,selection.kind==="unit"?"job":"unit"))):[];
 const pageSize=mode==="chart"&&view==="organization"?12:50;
 const total=view==="organization"?(mode==="chart"?childIds.length:treeRows.length):view==="jobs"?roles.length:pairs.length;
 const maxPage=Math.max(0,Math.ceil(total/pageSize)-1),safePage=Math.min(page,maxPage);
 const multi=[...index.jobs.keys()].filter(id=>index.count(id,"job")>1).length;
 const unassigned=data.complete.associations?[...index.jobs.keys()].filter(id=>index.count(id,"job")===0).length:undefined;
 const hasData=data.units.length+data.jobs.length+data.associations.length>0;
 return <section className="org-workspace" aria-label="Organization workspace">
  <div className="org-index-bar">
   <div><h2>Organization workspace</h2><p>{complete?"All three datasets traversed":hasData?"Partial organization index":"Load the organizational structure and role associations once."} <span className={complete?"org-good":"org-warning"}>{complete?"Complete coverage":hasData?"Partial coverage":"Not loaded"}</span></p></div>
   <div className="actions">{busy?<button onClick={cancel}>Pause load</button>:<button className="primary" disabled={disabled||complete||specs.every(s=>state.current.complete[s.key]||state.current[s.key].length>=s.max)} onClick={()=>void load()}>{hasData?"Resume organization load":"Load organization"}</button>}</div>
  </div>
  <div className="org-coverage" aria-label="Dataset coverage">{specs.map(s=><span key={s.key} className={data.complete[s.key]?"org-good":"org-muted"}>{s.dataset} · {displayCount(data[s.key].length,data.complete[s.key])}{data.complete[s.key]?" · complete":""}</span>)}</div>
  {message&&<p role="status" className="org-feedback">{message}</p>}{error&&<p role="alert" className="error">{error}</p>}
  <details className="org-limits"><summary>Coverage &amp; read limits</summary><p>Explicit read-only loading in pages of 500, using the existing session query budget and cache. Up to 5,000 units, 5,000 job titles and 20,000 associations. Partial counts are lower bounds; missing links or parents may not yet be loaded. Separate transactions are not a point-in-time snapshot. No employee records are read.</p></details>
  {hasData||complete?<><nav className="org-tabs" aria-label="Organization views">{views.map(v=><button key={v.id} aria-pressed={view===v.id} onClick={()=>switchView(v.id)}>{v.name}</button>)}</nav>
  <div className={"org-layout"+(selection?" has-detail":"")}>
  <div className="org-main">
   {view==="overview"?<>
    <div className="org-metrics">{[{name:"Organizational units",value:displayCount(index.units.size,data.complete.units),tone:"unit",go:"organization" as View},{name:"Job titles",value:displayCount(index.jobs.size,data.complete.jobs),tone:"job",go:"jobs" as View},{name:"Associations",value:displayCount(index.pairs.length,data.complete.associations),tone:"job",go:"associations" as View},{name:"Cross-unit job titles",value:displayCount(multi,data.complete.jobs&&data.complete.associations),tone:"cross",go:"jobs" as View}].map(m=><button key={m.name} className={"org-metric "+m.tone} onClick={()=>{switchView(m.go);setRoleFilter(m.tone==="cross"?"multi":"all");}}><small>{m.name}</small><strong>{m.value}</strong><span>Explore →</span></button>)}</div>
    <div className="org-overview-note"><h3>Role distribution</h3><div className="org-distribution"><span>Cross-unit roles <strong className="org-cross">{displayCount(multi,data.complete.jobs&&data.complete.associations)}</strong></span><span>Unassigned roles <strong>{unassigned===undefined?"Unknown until links complete":displayCount(unassigned,data.complete.jobs)}</strong></span><span>Root units <strong>{displayCount(index.roots.length,data.complete.units)}</strong></span></div><p>Roles represent job titles, not employees. Cross-unit means the same job-title ID is linked to more than one unit.</p></div>
   </>:<>
    <div className="org-controls">
     {!(view==="organization"&&mode==="chart")&&<input aria-label="Search organization index" placeholder={view==="organization"?"Find loaded units…":view==="jobs"?"Find loaded job titles…":"Filter loaded associations…"} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>}
     {view==="organization"&&<div className="actions"><button aria-pressed={mode==="tree"} onClick={()=>{setMode("tree");setPage(0);}}>Tree</button><button aria-pressed={mode==="chart"} onClick={()=>{setMode("chart");setPage(0);}}>Chart</button></div>}
     {view==="jobs"&&<><select aria-label="Role association filter" value={roleFilter} onChange={e=>{setRoleFilter(e.target.value);setPage(0);}}><option value="all">All roles</option><option value="multi">Cross-unit</option><option value="single" disabled={!data.complete.associations}>Single unit</option><option value="none" disabled={!data.complete.associations}>Unassigned</option></select><select aria-label="Role ordering" value={order} onChange={e=>{setOrder(e.target.value);setPage(0);}}><option value="units">Most units first</option><option value="name">Name A–Z</option></select></>}
     {view==="associations"&&<div className="actions"><button aria-pressed={associationMode==="table"} onClick={()=>setAssociationMode("table")}>Table</button><button aria-pressed={associationMode==="matrix"} onClick={()=>setAssociationMode("matrix")}>Matrix</button></div>}
    </div>
    {view==="organization"&&index.unresolved.length>0&&<p className="org-warning org-feedback">{index.unresolved.length} unresolved unit links · {data.complete.units?"missing parents or cycles":"parents may not be loaded yet; cycles are isolated"}</p>}
    {view==="organization"&&mode==="tree"&&<div className="org-tree">
     {treeRows.slice(safePage*pageSize,(safePage+1)*pageSize).map(({id,depth})=>{const u=index.units.get(id)!;const kids=index.children.get(id)??[];return <div className={"org-tree-row"+(selection?.kind==="unit"&&selection.id===id?" current":"")} key={id} style={{paddingInlineStart:Math.min(depth,8)*15+8}}>{kids.length&&!term?<button aria-label={(expanded.has(id)?"Collapse ":"Expand ")+u.name} aria-expanded={expanded.has(id)} className="org-chevron" onClick={()=>toggle(id)}>{expanded.has(id)?"▾":"▸"}</button>:<span className="org-chevron-placeholder"/>}<button className="org-node-name" onClick={()=>{setFocus(id);select("unit",id);}}><span aria-hidden="true" className="org-unit-icon">▦</span>{u.name}{index.issues.has(id)&&<small className="org-warning"> · {index.issues.get(id)==="cycle"?"Cycle":"Unresolved parent"}</small>}</button><span className="org-count">{relationCount(index.count(id,"unit"),data.complete.associations)} roles</span></div>;})}
    </div>}
    {view==="organization"&&mode==="chart"&&<div className="org-chart">
     <div className="org-breadcrumb"><button onClick={()=>{setFocus(undefined);setPage(0);}}>Roots</button>{focused&&index.breadcrumb(focused.id).slice(-5).map(u=><button key={u.id} onClick={()=>focusUnit(u.id)}>{u.name}</button>)}</div>
     {focused&&<button className="org-chart-node focused" onClick={()=>select("unit",focused.id)}><strong>{focused.name}</strong><small>{relationCount(index.count(focused.id,"unit"),data.complete.associations)} direct roles</small></button>}
     <div className="org-chart-caption">{focused?"Direct child units":"Root units"} · {childIds.length} loaded</div>
     <div className={"org-chart-children"+(focused?" has-parent":"")}>{childIds.slice(safePage*pageSize,(safePage+1)*pageSize).map(id=><button key={id} className="org-chart-node" onClick={()=>focusUnit(id)}><strong>{index.name(id,"unit")}</strong><small>{relationCount(index.count(id,"unit"),data.complete.associations)} roles · {index.children.get(id)?.length??0} loaded subunits</small></button>)}</div>
     {!childIds.length&&<p className="empty">{data.complete.units?"No child units":"No child units loaded"}</p>}
    </div>}
    {view==="jobs"&&<div className="table-scroll org-table"><table><thead><tr><th>Job title</th><th>Associated units</th><th>Distribution</th></tr></thead><tbody>{roles.slice(safePage*pageSize,(safePage+1)*pageSize).map(j=>{const n=index.count(j.id,"job"),ids=[...(index.unitsByRole.get(j.id)??[])];return <tr key={j.id} className={selection?.kind==="job"&&selection.id===j.id?"selected":""}><td><button className="link" onClick={()=>select("job",j.id)}>{j.name}</button></td><td><span className={n>1?"org-cross org-number":"org-number"}>{relationCount(n,data.complete.associations)}</span></td><td><span className={n>1?"org-cross":"org-muted"}>{n>1?"Cross-unit":data.complete.associations?n===1?"Single unit":"Unassigned":"Not fully known"}</span><small>{ids.slice(0,2).map(id=>index.name(id,"unit")).join(" · ")}{ids.length>2?" +"+(ids.length-2):""}</small></td></tr>;})}</tbody></table></div>}
    {view==="associations"&&associationMode==="table"&&<div className="table-scroll org-table"><table><thead><tr><th>Organizational unit</th><th>Job title</th></tr></thead><tbody>{pairs.slice(safePage*pageSize,(safePage+1)*pageSize).map(a=><tr key={a.unitId+":"+a.jobId}><td><button className="link org-unit-text" onClick={()=>select("unit",a.unitId)}>{a.unit}</button></td><td><button className={"link "+(index.count(a.jobId,"job")>1?"org-cross":"")} onClick={()=>select("job",a.jobId)}>{a.job}</button></td></tr>)}</tbody></table></div>}
    {view==="associations"&&associationMode==="matrix"&&<CoverageMatrix pairs={pairs} index={index} select={select} complete={data.complete.associations}/>}
    {total===0&&!(view==="organization"&&mode==="chart")&&<p className="empty">No matches in loaded data.</p>}
    {!(view==="associations"&&associationMode==="matrix")&&<div className="db-pagination"><small>{total.toLocaleString()} {term?"matching ":""}loaded · page {safePage+1} of {maxPage+1}</small><div className="actions"><button disabled={safePage===0} onClick={()=>setPage(safePage-1)}>Previous</button><button disabled={safePage>=maxPage} onClick={()=>setPage(safePage+1)}>Next</button></div></div>}
   </>}
  </div>
  {selection&&<section className="org-detail" aria-label="Organization record details">
   <div className="org-detail-actions">{history.length>0&&<button onClick={back}>← Back</button>}<button onClick={()=>{setSelection(undefined);setHistory([]);}}>Close detail</button></div>
   <small className={selection.kind==="unit"?"org-unit-text":"org-cross"}>{selection.kind==="unit"?"ORGANIZATIONAL UNIT":"JOB TITLE"}</small><h2>{index.name(selection.id,selection.kind)}</h2>
   {selection.kind==="unit"&&<div className="org-breadcrumb">{index.breadcrumb(selection.id).slice(-5).map(u=><button key={u.id} onClick={()=>select("unit",u.id)}>{u.name}</button>)}</div>}
   <h3>{selection.kind==="unit"?"Directly associated job titles":"Associated organizational units"} <span className="org-number">{relationCount(selectedIds.length,data.complete.associations)}</span></h3>
   {!selectedIds.length&&<p className="muted">{data.complete.associations?"No explicit associations":"No associations loaded yet"}</p>}
   {selectedIds.slice(detailPage*50,(detailPage+1)*50).map(id=><button className="org-related" key={id} onClick={()=>select(selection.kind==="unit"?"job":"unit",id)}><span>{index.name(id,selection.kind==="unit"?"job":"unit")}</span>{selection.kind==="unit"&&<small className={index.count(id,"job")>1?"org-cross":"org-muted"}>{relationCount(index.count(id,"job"),data.complete.associations)} units</small>}<span>›</span></button>)}
   {selectedIds.length>50&&<div className="actions"><button disabled={!detailPage} onClick={()=>setDetailPage(n=>n-1)}>Previous</button><button disabled={(detailPage+1)*50>=selectedIds.length} onClick={()=>setDetailPage(n=>n+1)}>Next</button></div>}
   {selection.kind==="unit"&&<><h3>Child units</h3><p className="muted">{index.children.get(selection.id)?.length??0} loaded</p><button onClick={()=>{focusUnit(selection.id);switchView("organization");setMode("chart");}}>Explore this branch →</button></>}
  </section>}
  </div></>:<div className="db-empty-state"><h2>Explore the company structure</h2><p>Load the index to see the organization chart, cross-unit roles and all loaded associations.</p></div>}
 </section>;
}
function CoverageMatrix({pairs,index,select,complete}:{pairs:OrgAssociation[];index:ReturnType<typeof organizationIndex>;select:(kind:Selection["kind"],id:number)=>void;complete:boolean}){
 const [offset,setOffset]=useState(0),[unitOffset,setUnitOffset]=useState(0);
 const jobs=[...new Set(pairs.map(a=>a.jobId))],units=[...new Set(pairs.map(a=>a.unitId))];
 const jStart=Math.min(offset,Math.max(0,jobs.length-1)),uStart=Math.min(unitOffset,Math.max(0,units.length-1));
 const shownJobs=jobs.slice(jStart,jStart+12),shownUnits=units.slice(uStart,uStart+8);
 const pairSet=new Set(index.pairs.map(a=>a.unitId+":"+a.jobId));
 return <div className="org-matrix"><p className="muted">Compare up to 12 roles × 8 units at a time. {complete?"Empty cells are unlinked in the acquired index.":"Empty cells may be not loaded."}</p><div className="table-scroll"><table><thead><tr><th>Job title</th>{shownUnits.map(id=><th key={id}><button className="link" onClick={()=>select("unit",id)}>{index.name(id,"unit")}</button></th>)}</tr></thead><tbody>{shownJobs.map(id=><tr key={id}><td><button className="link" onClick={()=>select("job",id)}>{index.name(id,"job")}</button></td>{shownUnits.map(u=><td key={u}><span aria-label={pairSet.has(u+":"+id)?"Associated":complete?"Not associated":"Unknown"} className={"org-matrix-cell"+(pairSet.has(u+":"+id)?index.count(id,"job")>1?" cross":" linked":"")}>{pairSet.has(u+":"+id)?"●":complete?"—":"?"}</span></td>)}</tr>)}</tbody></table></div><div className="db-pagination"><div className="actions"><button disabled={!jStart} onClick={()=>setOffset(Math.max(0,jStart-12))}>Previous roles</button><button disabled={jStart+12>=jobs.length} onClick={()=>setOffset(jStart+12)}>Next roles</button></div><div className="actions"><button disabled={!uStart} onClick={()=>setUnitOffset(Math.max(0,uStart-8))}>Previous units</button><button disabled={uStart+8>=units.length} onClick={()=>setUnitOffset(uStart+8)}>Next units</button></div></div></div>;
}

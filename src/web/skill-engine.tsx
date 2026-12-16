import {useState} from "react";
import {api} from "./api";
import {useResource} from "./useResource";
import {ContextSummary} from "./resource-context";
import {JsonViewer} from "./json-viewer";

type SkillTable={schema:string;name:string;columns:{name:string;type:string}[];primaryKey:string[]};
export type SkillCatalog={database:string;readOnly:boolean;tables:SkillTable[]};
type Page={columns:string[];rows:{fingerprint:string;cells:(string|null)[]}[];hasMore:boolean};
type RecordPreview={text:string;truncated:boolean};
const keyOf=(t:SkillTable)=>t.schema+"."+t.name;
function RecordDetail({profile,table,page,index,fingerprint,onClose}:{profile:string;table:SkillTable;page:number;index:number;fingerprint:string;onClose:()=>void}){
 const detail=useResource(s=>api<RecordPreview>("db/skill-detail",{profile,schema:table.schema,table:table.name,page:String(page),index:String(index),fingerprint},s),JSON.stringify([profile,keyOf(table),page,index,fingerprint]));
 return <section className="panel skill-detail" aria-label="Skill Engine record details">
  <div className="toolbar wrap"><div><h2>Record details</h2><small>{keyOf(table)}</small></div><button onClick={onClose}>Close</button></div>
  {detail.loading&&<p role="status">Loading record…</p>}
  {detail.error&&<p role="alert" className="error">{detail.error} <button onClick={detail.refresh}>Retry</button></p>}
  {detail.data&&<>{detail.data.truncated&&<p className="notice">Large record: showing the first 200,000 characters only.</p>}{!detail.data.truncated&&<ContextSummary value={detail.data.text}/>}<JsonViewer text={detail.data.text} truncated={detail.data.truncated}/></>}
 </section>;
}
function TableRecords({profile,table,onRefreshCatalog}:{profile:string;table:SkillTable;onRefreshCatalog:()=>void}){
 const [page,setPage]=useState(0);
 const [selected,setSelected]=useState<{index:number;fingerprint:string}>();
 const rows=useResource(s=>api<Page>("db/skill-page",{profile,schema:table.schema,table:table.name,page:String(page)},s),JSON.stringify([profile,keyOf(table),page]));
 function go(next:number){setSelected(undefined);setPage(next);}
 return <>
  <section className="panel skill-table-panel" aria-label="Skill Engine records">
   <div className="toolbar wrap"><div><h2 className="break">{table.name}</h2><small>{table.schema} · {table.columns.length} columns</small></div><button onClick={()=>{setSelected(undefined);onRefreshCatalog();rows.refresh();}}>Refresh</button></div>
   <details><summary>Column definitions</summary><div className="skill-column-list">{table.columns.map(c=><div key={c.name}><strong>{c.name}</strong><small>{c.type}{table.primaryKey.includes(c.name)?" · Primary key":""}</small></div>)}</div></details>
   {rows.loading&&<p role="status" className="muted">Loading records…</p>}
   {rows.error&&<p role="alert" className="error">{rows.error} <button onClick={rows.refresh}>Retry</button></p>}
   {rows.data&&!rows.error&&<><div className="table-scroll skill-table"><table><thead><tr><th>Record</th>{rows.data.columns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>
    {rows.data.rows.map((r,index)=><tr key={index+":"+r.fingerprint} className={selected?.index===index?"selected":""}><td><button className="link" onClick={()=>setSelected({index,fingerprint:r.fingerprint})}>View #{page*20+index+1}</button></td>{r.cells.map((v,i)=><td key={i}>{v===null?<span className="muted">NULL</span>:v}</td>)}</tr>)}
   </tbody></table></div>{!rows.data.rows.length&&<p className="empty">No records on this page.</p>}
   <div className="db-pagination"><small>{rows.data.rows.length} records · page {page+1} · abbreviated cells</small><div className="actions"><button disabled={page===0||rows.loading} onClick={()=>go(page-1)}>Previous</button><button disabled={!rows.data.hasMore||rows.loading} onClick={()=>go(page+1)}>Next</button></div></div></>}
  </section>
  {selected&&<RecordDetail key={page+":"+selected.index+":"+selected.fingerprint} profile={profile} table={table} page={page} {...selected} onClose={()=>setSelected(undefined)}/>}
 </>;
}
export function SkillEngineWorkspace({profile,catalog,onRefresh}:{profile:string;catalog:SkillCatalog;onRefresh:()=>void}){
 const [choice,setChoice]=useState("");
 const [filter,setFilter]=useState("");
 const tables=catalog.tables;
 const selected=tables.find(t=>keyOf(t)===choice)??tables.find(t=>t.name==="generation_run")??tables[0];
 const schemas=[...new Set(tables.map(t=>t.schema))];
 const matching=tables.filter(t=>keyOf(t).toLowerCase().includes(filter.toLowerCase()));
 return <section className="skill-workspace">
  <div className="panel"><div className="toolbar wrap"><div><h2>Skill Engine</h2><small className="break">{catalog.database} · {schemas.length} schemas · {tables.length} tables · read only</small></div><button onClick={onRefresh}>Refresh tables</button></div>
   {!tables.length?<p className="empty">No readable user tables found in this database.</p>:<>
    <div className="skill-picker"><label>Find a table<input value={filter} placeholder="Runs, costs, artifacts…" onChange={e=>setFilter(e.target.value)}/></label>
    <label>Schema / table<select aria-label="Skill Engine table" value={selected?keyOf(selected):""} onChange={e=>setChoice(e.target.value)}>{selected&&!matching.includes(selected)&&<option value={keyOf(selected)}>{keyOf(selected)} (current)</option>}{schemas.map(schema=>{const group=matching.filter(t=>t.schema===schema);return group.length>0&&<optgroup key={schema} label={schema}>{group.map(t=><option key={keyOf(t)} value={keyOf(t)}>{t.name}</option>)}</optgroup>;})}</select></label></div>
    {!matching.length&&<p className="muted">No matching tables.</p>}
   </>}
  </div>
  {selected&&<TableRecords key={keyOf(selected)} profile={profile} table={selected} onRefreshCatalog={onRefresh}/>}
 </section>;
}

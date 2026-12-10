import {useEffect,useRef,useState} from "react";
import {apiUrl} from "./api";
type Report={id:string;mode:"platform"|"dedicated";checkedAt:number;connectAllowed:false;checks:{id:string;status:"pass"|"blocked"|"unknown";message:string}[]};
const names:Record<string,string>={profile:"AWS profile",identity:"Account identity",rds:"RDS availability",reader:"Existing reader metadata",ca:"Local CA bundle",transport:"Approved transport",iam:"IAM least privilege",postgres:"PostgreSQL / TLS audit",approval:"Rollout approval"};
export function TenantAccessCheck({tenant}:{tenant:{id:string;label:string;reason?:string;mode?:string}}){
 const [report,setReport]=useState<Report>(),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const request=useRef<AbortController|undefined>(undefined);
 useEffect(()=>()=>{request.current?.abort();},[]);
 async function inspect(){
  if(request.current)return;
  const c=new AbortController();request.current=c;setBusy(true);setError("");
  try{
   const r=await fetch(apiUrl("db/inspect",{id:tenant.id}),{method:"POST",headers:{"X-Explorer-Intent":"tenant-session"},cache:"no-store",signal:c.signal});
   const data=await r.json();if(!r.ok)throw Error(data.error??"Check failed");
   if(!c.signal.aborted)setReport(data);
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Check failed");}
  finally{if(request.current===c)request.current=undefined;if(!c.signal.aborted)setBusy(false);}
 }
 return <div className="notice" aria-label="Tenant access qualification">
  <div className="toolbar wrap"><div><strong>{tenant.label} · Access qualification</strong><p>{tenant.mode??"Managed"} · Connection blocked</p></div><button disabled={busy} onClick={()=>void inspect()}>{busy?"Checking metadata…":"Run access checks"}</button></div>
  <p>No database connection, secret value retrieval, tunnel creation or infrastructure change. Metadata checks are cached for 15 minutes.</p>
  {error&&<p role="alert" className="error">{error}</p>}
  {report&&<><small>Checked {new Date(report.checkedAt).toLocaleString()} · {report.mode}</small><div className="table-scroll"><table><thead><tr><th>Requirement</th><th>Status</th><th>Evidence</th></tr></thead><tbody>{report.checks.map(c=><tr key={c.id}><td>{names[c.id]??c.id}</td><td className={c.status==="pass"?"good":c.status==="blocked"?"bad":"muted"}>{c.status==="pass"?"Found / matched":c.status==="blocked"?"Blocked":"Not verified"}</td><td style={{whiteSpace:"normal"}}>{c.message}</td></tr>)}</tbody></table></div><p>Connect remains disabled. Metadata alone cannot authorize access. An approved dedicated reader and provider rollout are required.</p></>}
 </div>;
}

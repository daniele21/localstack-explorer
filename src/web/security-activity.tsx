import {useEffect,useRef,useState} from "react";
import {api} from "./api";
import {useResource} from "./useResource";
import type {ActivityEvent} from "../server/read-activity";
import type {ProviderTiming} from "../server/tenant-provider";
type ConnectionTiming=ProviderTiming&{catalogMs:number;overviewMs:number;totalMs:number;topologyCacheHit?:boolean};
type Snapshot={active:false}|{active:true;startedAt:number;idleDeadline:number;deadline:number;tlsVerified:boolean;readOnlyVerified:boolean;connectionTiming?:ConnectionTiming;authMode?:"reader"|"application-readonly";usage:{queries:number;maxQueries:number;pending:number;cacheHits:number;coalesced:number;cacheEntries:number;cacheBytes:number;started:number;completed:number;failed:number;cancelled:number;blocked:number;rows:number;bytes:number;durationMs:number;events:ActivityEvent[]}};
const names:Record<ActivityEvent["operation"],string>={"overview":"Connection metadata","organization-index":"Organization · index page","associations-export":"Associations · full export","associations-page":"Associations · page","job-titles-page":"Job titles · page","units-page":"Units · page","job-title-detail":"Job title · detail","unit-detail":"Unit · detail"};
const duration=(ms:number)=>ms<1000?ms+" ms":(ms/1000).toFixed(1)+" s";
const bytes=(n:number)=>n<1024?n+" B":(n/1024).toFixed(1)+" KiB";
const remaining=(ms:number)=>{const s=Math.max(0,Math.ceil(ms/1000));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");};
export function SecurityActivity({profile,session,onExpired}:{profile:string;session:string;onExpired:()=>void}){
 const snapshot=useResource(s=>api<Snapshot>("db/activity",{profile,session},s),JSON.stringify([profile,session]),5000);
 const [now,setNow]=useState(Date.now);
 const expired=useRef(onExpired);expired.current=onExpired;
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
 useEffect(()=>{if(snapshot.data?.active===false)expired.current();},[snapshot.data]);
 const data=snapshot.data?.active===true?snapshot.data:undefined;
 const usage=data?.usage;
 return <section className="panel security-activity" aria-label="Security and activity">
  <details className="db-security-disclosure"><summary><h2>Security &amp; Activity</h2><span className="db-security-summary">{data&&usage?<><span className={data.readOnlyVerified?"good":"bad"}>{data.readOnlyVerified?"Read-only transaction":"Unverified"}</span><span>{usage.queries} / {usage.maxQueries} queries</span><span className={data.idleDeadline-now<30000?"org-warning":""}>Idle {remaining(data.idleDeadline-now)}</span></>:<span>Session status</span>}</span></summary>
  <div className="toolbar wrap"><small>Session diagnostics</small><button onClick={snapshot.refresh}>Refresh activity</button></div>
  <p className="muted">Local memory only. Activity refresh never queries the database, contacts AWS or extends the session.</p>
  {snapshot.error&&<p className="error" role="alert">Activity unavailable: {snapshot.error}</p>}
  {!data&&!snapshot.error&&<p className="muted">Waiting for session status…</p>}
  {data&&usage&&<>
   <div className="security-status"><span className={data.readOnlyVerified?"good":"bad"}>{data.readOnlyVerified?"✓ Read-only transaction verified":"Read-only unverified"}</span><span className={data.tlsVerified?"good":"bad"}>{data.tlsVerified?"✓ TLS identity verified":"TLS identity unverified"}</span><span>IAM least privilege: not verified</span></div>
   {data.authMode==="application-readonly"&&<p className="notice">Application credential · read-only transactions enforced by the client; database write privileges are not excluded.</p>}
   {data.connectionTiming&&<details><summary>Connection timing · {duration(data.connectionTiming.totalMs)}</summary>
    <div className="security-lease">
     <span>Catalog <strong>{duration(data.connectionTiming.catalogMs)}</strong></span>
     {(["discoveryMs","identityMs","transportMs","credentialMs","preflightMs","providerTotalMs"] as const).map((key,i)=>data.connectionTiming?.[key]!==undefined&&<span key={key}>{["Tenant discovery","AWS identity","SSM & network","Credential lookup","PostgreSQL preflight","Provider total"][i]} <strong>{duration(data.connectionTiming[key]!)}</strong></span>)}
     <span>Core PostgreSQL check <strong>{duration(data.connectionTiming.overviewMs)}</strong></span>
     {data.connectionTiming.topologyCacheHit!==undefined&&<span>Topology cache <strong>{data.connectionTiming.topologyCacheHit?"Hit":"Miss / not used"}</strong></span>}
    </div><small>Measured on this connection, not estimated. Transport and credential lookup overlap; phase times are not additive. First data-page latency appears in the activity log.</small>
   </details>}
   <div className="security-metrics">
    <article><small>Query budget used</small><strong>{usage.queries} / {usage.maxQueries}</strong><progress value={usage.queries} max={usage.maxQueries}/></article>
    <article><small>Reads avoided</small><strong>{(usage.cacheHits??0)+(usage.coalesced??0)}</strong><small>{usage.cacheHits??0} cache hits · {usage.coalesced??0} shared requests</small></article>
    <article><small>Returned rows</small><strong>{usage.rows.toLocaleString()}</strong><small>Includes lookahead</small></article>
    <article><small>Query output</small><strong>{bytes(usage.bytes)}</strong><small>Successful psql stdout</small></article>
    <article><small>Query elapsed</small><strong>{duration(usage.durationMs)}</strong><small>Includes connection</small></article>
   </div>
   <div className="security-lease"><span>Idle expiry <strong>{remaining(data.idleDeadline-now)}</strong></span><span>Hard expiry <strong>{remaining(data.deadline-now)}</strong></span><span>Pending <strong>{usage.pending}</strong></span><span>Session cache <strong>{usage.cacheEntries??0} entries · {bytes(usage.cacheBytes??0)}</strong></span></div>
   <details><summary>Activity log · {usage.completed} completed · {usage.failed} failed · {usage.blocked} blocked · {usage.cancelled} cancelled</summary>
    <p className="muted">Last 30 events. Cached and shared requests do not consume query budget or count as database output. Cache size is serialized payload size, not JS heap usage. Counts cover only this core session, not provider preflight, AWS requests, RDS physical I/O or billed costs.</p>
    <div className="table-scroll"><table className="security-log"><thead><tr><th>Operation</th><th>Time</th><th>Result</th><th>Elapsed</th><th>Rows</th></tr></thead><tbody>{[...usage.events].reverse().map(e=><tr key={e.sequence}><td>{names[e.operation]}</td><td>{new Date(e.at).toLocaleTimeString()}</td><td className={["completed","cached","coalesced"].includes(e.outcome)?"good":"muted"}>{e.outcome}</td><td>{duration(e.durationMs)}</td><td>{e.rows}</td></tr>)}</tbody></table></div>
   </details>
  </>}
  </details>
 </section>;
}

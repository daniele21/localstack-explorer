import { createRoot } from "react-dom/client";
import { useState } from "react";
import { api, pretty } from "./api";
import { useResource } from "./useResource";
import { S3Explorer } from "./s3";
import { SQSMonitor } from "./sqs";
import "./style.css";
type Health = { endpoint: string; region: string; health: { version?: string; edition?: string; services?: Record<string,string> } };
function App() {
  const [tab,setTab] = useState("s3");
  const health = useResource(s => api<Health>("health",{},s), "health", 10000);
  const h = health.data;
  const connected = Boolean(h && !health.error);
  return <div className="shell">
    <aside><div className="brand"><img src="/brand/icon.svg" width="44" height="44" alt=""/><div className="brand-name">LocalStack<span>Explorer</span></div></div>
      <p className="nav-label">SERVICES</p>
      {[["s3","S3","Object storage"],["sqs","SQS","Message queues"],["health","Health","Instance status"]].map(([id,title,sub]) => <button key={id} aria-label={title} className={"nav "+(tab===id?"active":"")} onClick={()=>setTab(id)} aria-current={tab===id?"page":undefined}><strong>{title}</strong><small>{sub}</small></button>)}
      <div className="aside-bottom">LOCAL ONLY <span>·</span> READ ONLY</div>
    </aside>
    <main>
      <header><div><div className="eyebrow">LOCAL INFRASTRUCTURE</div><h1>{tab==="s3"?"S3 Explorer":tab==="sqs"?"SQS Monitor":"Instance health"}</h1></div><div className="connection"><span className={"dot "+(connected?"green":"")}/><span role="status">{connected?"Connected":health.loading?"Connecting":"Disconnected"}</span><small>{h?.endpoint ?? "LocalStack"}</small></div></header>
      {health.error && <div role="alert" className="error">LocalStack health check failed: {health.error} <button onClick={health.refresh}>Retry</button></div>}
      {tab==="s3"?<S3Explorer/>:tab==="sqs"?<SQSMonitor/>:<section><div className="metrics"><article><small>VERSION</small><strong>{h?.health.version??"—"}</strong></article><article><small>EDITION</small><strong>{h?.health.edition??"—"}</strong></article><article><small>ACTIVE SERVICES</small><strong>{h ? Object.values(h.health.services??{}).filter(s=>s==="running"||s==="available").length : "—"}</strong></article></div><div className="panel"><div className="toolbar"><h2>Active and expected services</h2><button onClick={health.refresh}>Refresh</button></div>{Object.entries(h?.health.services??{}).filter(([name,status])=>status!=="disabled"||name==="s3"||name==="sqs").map(([name,status])=><div className="service" key={name}><span>{name}</span><span className={status==="running"||status==="available"?"good":"muted"}>{status}</span></div>)}</div><details><summary>Raw health response</summary><pre>{pretty(h?.health)}</pre></details></section>}
    </main></div>;
}
createRoot(document.getElementById("root")!).render(<App/>);

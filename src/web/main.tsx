import { createRoot } from "react-dom/client";
import { useState, useEffect } from "react";
import { readLocation, resourceLink } from "./context";
import { api, pretty } from "./api";
import { useResource } from "./useResource";
import { S3Explorer } from "./s3";
import { SQSMonitor } from "./sqs";
import { Databases } from "./databases";
import "./style.css";
type Health = { endpoint: string; region: string; health: { version?: string; edition?: string; services?: Record<string,string> } };
function App() {
  const [location,setLocation]=useState(()=>readLocation(window.location.hash));
  useEffect(()=>{const update=()=>setLocation(readLocation(window.location.hash));window.addEventListener("hashchange",update);return()=>window.removeEventListener("hashchange",update)},[]);
  const tab=location.tab;
  function setTab(id:string){window.location.hash=resourceLink({tab:id}).slice(2);}
  const health = useResource(s => api<Health>("health",{},s), "health", 10000);
  const h = health.data;
  const connected = Boolean(h && !health.error);
  return <div className="shell">
    <aside><div className="brand"><img src="/brand/icon.svg" width="44" height="44" alt=""/><div className="brand-name">Infra<span>Lens</span></div></div>
      <p className="nav-label">LOCALSTACK</p>
      {[["s3","S3","Object storage"],["sqs","SQS","Message queues"],["health","Health","Instance status"]].map(([id,title,sub]) => <button key={id} aria-label={title} className={"nav "+(tab===id?"active":"")} onClick={()=>setTab(id)} aria-current={tab===id?"page":undefined}><strong>{title}</strong><small>{sub}</small></button>)}
      <p className="nav-label">DATA WORKSPACES</p>
      <button aria-label="Databases" className={"nav "+(tab==="databases"?"active":"")} onClick={()=>setTab("databases")} aria-current={tab==="databases"?"page":undefined}><strong>Databases</strong><small>Local &amp; managed tenants</small></button>
      <div className="aside-bottom">LOCAL-FIRST <span>·</span> READ ONLY</div>
    </aside>
    <main>
      <header><div><div className="eyebrow">{tab==="databases"?"DATA WORKSPACE":"LOCAL INFRASTRUCTURE"}</div><h1>{tab==="s3"?"S3 Explorer":tab==="sqs"?"SQS Monitor":tab==="databases"?"Databases":"Instance health"}</h1></div>{tab!=="databases"&&<div className="connection"><span className={"dot "+(connected?"green":"")}/><span role="status">{connected?"Connected":health.loading?"Connecting":"Disconnected"}</span><small>{h?.endpoint ?? "LocalStack"}</small></div>}</header>
      {tab!=="databases"&&health.error && <div role="alert" className="error">LocalStack health check failed: {health.error} <button onClick={health.refresh}>Retry</button></div>}
      {tab==="s3"?<S3Explorer key={JSON.stringify(location)} initial={location}/>:tab==="sqs"?<SQSMonitor key={JSON.stringify(location)} initialQueue={location.queue} initialRegion={location.region}/>:tab==="databases"?<Databases/>:<section><div className="metrics"><article><small>VERSION</small><strong>{h?.health.version??"—"}</strong></article><article><small>EDITION</small><strong>{h?.health.edition??"—"}</strong></article><article><small>ACTIVE SERVICES</small><strong>{h ? Object.values(h.health.services??{}).filter(s=>s==="running"||s==="available").length : "—"}</strong></article></div><div className="panel"><div className="toolbar"><h2>Active and expected services</h2><button onClick={health.refresh}>Refresh</button></div>{Object.entries(h?.health.services??{}).filter(([name,status])=>status!=="disabled"||name==="s3"||name==="sqs").map(([name,status])=><div className="service" key={name}><span>{name}</span><span className={status==="running"||status==="available"?"good":"muted"}>{status}</span></div>)}</div><details><summary>Raw health response</summary><pre>{pretty(h?.health)}</pre></details></section>}
    </main></div>;
}
createRoot(document.getElementById("root")!).render(<App/>);

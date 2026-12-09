import { useState } from "react";
import { api, pretty, dateLabel } from "./api";
import { extractContext, epochDate, messageAttributes, resourceLink } from "./context";
import { ContextSummary, CopyLink } from "./resource-context";
import { useResource } from "./useResource";
import { JsonViewer } from "./json-viewer";
type Queue={name:string;url:string;attributes:Record<string,string>;error?:string};
type Queues={queues:Queue[];next?:string};
type Messages={total:number;messages:Record<string,unknown>[]};
function QueueDetail({queue}:{queue:Queue}) {
  const [inspect,setInspect]=useState(false);
  const messages=useResource(s=>inspect?api<Messages>("sqs/messages",{name:queue.name},s):Promise.resolve(undefined),queue.name+":"+inspect);
  return <section className="panel detail"><div className="toolbar"><div><div className="eyebrow">QUEUE INSPECTOR</div><h2>{queue.name}</h2></div><button onClick={()=>{if(inspect)messages.refresh();else setInspect(true);}}>{inspect?"Refresh messages":"Inspect messages"}</button></div><p className="muted break">{queue.url}</p><CopyLink href={resourceLink({tab:"sqs",queue:queue.name})}/><dl className="context-grid"><div><dt>Queue created</dt><dd>{dateLabel(epochDate(queue.attributes.CreatedTimestamp,"seconds"))}</dd></div><div><dt>Queue last modified</dt><dd>{dateLabel(epochDate(queue.attributes.LastModifiedTimestamp,"seconds"))}</dd></div></dl>
    <p className="notice">Non-consuming inspection via LocalStack developer API. Includes invisible and delayed messages; no visibility changes.</p>
    {messages.error&&<p className="error" role="alert">Message inspection unavailable: {messages.error}. Queue attributes remain available. No ReceiveMessage fallback.</p>}
    {messages.loading&&inspect&&<p>Loading messages…</p>}
    {messages.data&&<><p className="muted">Showing {messages.data.messages.length} of {messages.data.total} messages in this snapshot.</p>{messages.data.messages.length===0&&<p className="empty">Queue is empty.</p>}{messages.data.messages.map((m,i)=>{const a=messageAttributes(m);const f=extractContext(m.Body);const label=f.find(x=>x.label==="Job type"||x.label==="Job title"||x.label==="Artifact type");return <details key={String(m.MessageId??i)} className="message"><summary><span>{String(m.MessageId??"Message "+(i+1))}</span>{label&&<span className="message-label">{label.value}</span>}<small className="message-label">Sent: {dateLabel(epochDate(a.SentTimestamp,"milliseconds"))}</small></summary><dl className="context-grid"><div><dt>Sent to SQS</dt><dd>{dateLabel(epochDate(a.SentTimestamp,"milliseconds"))}</dd></div><div><dt>First received</dt><dd>{dateLabel(epochDate(a.ApproximateFirstReceiveTimestamp,"milliseconds"))}</dd></div><div><dt>Receive count</dt><dd>{a.ApproximateReceiveCount??"Not available"}</dd></div></dl><ContextSummary value={m.Body}/><JsonViewer text={typeof m.Body==="string"?m.Body:pretty(m.Body)}/><details><summary>Message attributes</summary><pre>{pretty({...m,Body:undefined})}</pre></details></details>})}</>}
    <details><summary>Queue attributes / DLQ configuration</summary><pre>{pretty(queue.attributes)}</pre></details>
  </section>;
}
export function SQSMonitor({initialQueue=""}:{initialQueue?:string}) {
  const [token,setToken]=useState<string|undefined>();
  const [history,setHistory]=useState<(string|undefined)[]>([]);
  const [auto,setAuto]=useState(true);
  const [name,setName]=useState(initialQueue);
  const [search,setSearch]=useState("");
  const list=useResource(s=>api<Queues>("sqs/queues",{token},s),JSON.stringify([token]),auto?5000:0);
  const rows=list.data?.queues??[];
  const listed=rows.find(q=>q.name===name);
  const direct=useResource(s=>name&&!listed?api<Queue>("sqs/queue",{name},s):Promise.resolve(undefined),JSON.stringify([name,!!listed]),auto?5000:0);
  const selected=listed??direct.data;
  const count=(q:Queue,k:string)=>q.attributes[k]??"—";
  return <section><p className="description">Track queue depth and inspect payloads without consuming messages.</p>
    <div className="panel"><div className="toolbar wrap"><input aria-label="Filter queues" placeholder="Filter queues…" value={search} onChange={e=>setSearch(e.target.value)}/><div className="actions"><label><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/> Auto refresh · 5s</label><button onClick={list.refresh}>Refresh</button></div></div>
      {list.error&&<p role="alert" className="error">{list.error} {rows.length?"(showing last snapshot)":""}</p>}
      {list.loading&&!list.data&&<p>Loading queues…</p>}
      <div className="table-scroll"><table><thead><tr><th>Queue</th><th>Pending</th><th>In flight</th><th>Delayed</th><th>Queue created</th></tr></thead><tbody>{rows.filter(q=>q.name.toLowerCase().includes(search.toLowerCase())).map(q=><tr key={q.name} className={name===q.name?"selected":""}><td><button className="link" onClick={()=>setName(q.name)}>{q.name}</button>{(/(?:^|[-_])(?:dlq|dead[-_]?letter)(?:$|[-_.])/i.test(q.name))&&<small className="dlq">Possible DLQ · name match</small>}{q.error&&<small className="bad">{q.error}</small>}</td><td>{count(q,"ApproximateNumberOfMessages")}</td><td>{count(q,"ApproximateNumberOfMessagesNotVisible")}</td><td>{count(q,"ApproximateNumberOfMessagesDelayed")}</td><td>{dateLabel(epochDate(q.attributes.CreatedTimestamp,"seconds"))}</td></tr>)}</tbody></table></div>
      {list.data&&!rows.length&&<p className="empty">No queues found.</p>}
      <div className="toolbar"><small>Approximate counts · page {history.length+1}</small><div className="actions"><button disabled={!history.length} onClick={()=>{setToken(history.at(-1));setHistory(h=>h.slice(0,-1));setName("");}}>Previous</button><button disabled={!list.data?.next} onClick={()=>{setHistory(h=>[...h,token]);setToken(list.data?.next);setName("");}}>Next</button></div></div>
    </div>{name&&!listed&&direct.error&&<p role="alert" className="error">{direct.error}</p>}{selected&&<QueueDetail key={selected.name} queue={selected}/>}</section>;
}

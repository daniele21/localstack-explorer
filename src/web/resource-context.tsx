import { useState } from "react";
import { dateLabel } from "./api";
import { extractContext, resourceLink, s3Link } from "./context";
export function ContextSummary({value,bucket}:{value:unknown;bucket?:string}){
 const fields=extractContext(value);
 if(!fields.length)return null;
 return <section className="context-summary"><h3>Context from stored data</h3><dl className="context-grid">{fields.map((f,i)=>{
 const link=f.kind==="s3"?s3Link(f.value):f.kind==="id"?resourceLink({tab:"s3",...(bucket?{bucket}:{}),search:f.value}):undefined;
 return <div key={f.path+i}><dt>{f.label}<small title={f.path}>{f.path}</small></dt><dd>{link?<a href={link} className="link" title={f.kind==="id"?"Search this identifier in S3 paths (select the bucket if needed)":"Open referenced S3 object"}>{f.value}</a>:f.kind==="date"?dateLabel(f.value):f.value}</dd></div>
 })}</dl><small>Extracted from explicit fields. Identifier links search S3 paths in the selected bucket (change bucket if necessary); they are not verified relationships.</small></section>
}
export function CopyLink({href}:{href:string}){
 const [status,setStatus]=useState("");
 return <span className="copy-link"><button onClick={async()=>{try{await navigator.clipboard.writeText(new URL(href,window.location.origin).href);setStatus("Copied")}catch{setStatus("Copy unavailable")}}}>Copy link</button>{status&&<small role="status">{status}</small>}</span>
}

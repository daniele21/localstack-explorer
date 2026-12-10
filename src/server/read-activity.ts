export type ReadOperation="overview"|"organization-index"|"associations-export"|"associations-page"|"job-titles-page"|"units-page"|"job-title-detail"|"unit-detail";
export type ActivityEvent={sequence:number;at:number;operation:ReadOperation;outcome:"completed"|"failed"|"cancelled"|"blocked"|"cached"|"coalesced";durationMs:number;rows:number;bytes:number};
export function createReadActivity(){
 let sequence=0,started=0,completed=0,failed=0,cancelled=0,blocked=0,rows=0,bytes=0,durationMs=0;
 const events:ActivityEvent[]=[];
 function finish(operation:ReadOperation,outcome:ActivityEvent["outcome"],elapsed=0,returnedRows=0,payloadBytes=0){
  if(outcome==="completed"){completed++;rows+=returnedRows;bytes+=payloadBytes;}
  else if(outcome==="failed")failed++;
  else if(outcome==="cancelled")cancelled++;
  else if(outcome==="blocked")blocked++;
  durationMs+=elapsed;
  events.push({sequence:++sequence,at:Date.now(),operation,outcome,durationMs:elapsed,rows:returnedRows,bytes:payloadBytes});
  if(events.length>30)events.shift();
 }
 return {start:()=>{started++;},finish,snapshot:()=>({started,completed,failed,cancelled,blocked,rows,bytes,durationMs,events:events.map(e=>({...e}))})};
}
export function countResultRows(result:unknown):number{
 if(!result||typeof result!=="object")return 0;
 const r=result as Record<string,unknown>;
 return (Array.isArray(r.rows)?r.rows.length:0)+(r.record&&typeof r.record==="object"?1:0)+(Array.isArray(r.related)?r.related.length:0)+(Array.isArray(r.children)?r.children.length:0);
}

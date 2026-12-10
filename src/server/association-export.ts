export type Association={unitId:number;jobId:number;unit:string;job:string};
function validId(x:unknown):x is number{return typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;}
export function associationRows(value:unknown,operation:string):Association[]{
 if(!value||typeof value!=="object")return [];
 const v=value as Record<string,any>;
 const rows:Association[]=operation==="associations-page"&&Array.isArray(v.rows)?v.rows.slice(0,50):[];
 if((operation==="job-title-detail"||operation==="unit-detail")&&v.record&&Array.isArray(v.related)){
  const r=v.record;
  for(const other of v.related.slice(0,50))if(other&&typeof other==="object"){
   rows.push(operation==="job-title-detail"?{unitId:other.id,jobId:r.id,unit:other.name,job:r.name}:{unitId:r.id,jobId:other.id,unit:r.name,job:other.name});
  }
 }
 return rows.filter(x=>x&&validId(x.unitId)&&validId(x.jobId)&&typeof x.unit==="string"&&typeof x.job==="string");
}
export function collectAssociations(entries:Iterable<{operation:string;value:unknown}>){
 const map=new Map<string,Association>();
 for(const e of entries)for(const r of associationRows(e.value,e.operation))map.set(r.unitId+":"+r.jobId,r);
 return [...map.values()].sort((a,b)=>a.unitId-b.unitId||a.jobId-b.jobId);
}
// Neutralize spreadsheet formula injection; escape delimiters, newlines and quotes.
function cell(x:string){
 const safe=/^[\s\u0000-\u001f]*[=+\-@]/u.test(x)||/^[\t\r\n]/.test(x)?"'"+x:x;
 return '"'+safe.replace(/"/g,'""')+'"';
}
export function associationsCSV(label:string,rows:Association[]){
 return "\uFEFFNomeAzienda,Unita,JobTitle\r\n"+rows.map(r=>[label,r.unit,r.job].map(cell).join(",")).join("\r\n")+(rows.length?"\r\n":"");
}

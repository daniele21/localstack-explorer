// Explicit field names only. These are hints from stored data, not inferred relationships.
export type ContextField={label:string;value:string;kind:"id"|"label"|"date"|"s3";path:string};
const names:Record<string,[string,ContextField["kind"]]> = {
 runid:["Run ID","id"], requestid:["Request ID","id"], jobid:["Job ID","id"], asyncjobid:["Async job ID","id"], correlationid:["Correlation ID","id"], traceid:["Trace ID","id"], scopeid:["Scope ID","id"], artifactid:["Artifact ID","id"],
 jobtype:["Job type","label"], artifacttype:["Artifact type","label"], artifactkind:["Artifact kind","label"], status:["Status","label"], role:["Role","label"], rolename:["Role","label"], roletitle:["Role title","label"], jobtitle:["Job title","label"], company:["Company","label"], companyname:["Company","label"],
 createdat:["Created at","date"], updatedat:["Updated at","date"], startedat:["Started at","date"], completedat:["Completed at","date"], finishedat:["Finished at","date"], generatedat:["Generated at","date"], timestamp:["Timestamp","date"],
 s3uri:["S3 URI","s3"], artifacturi:["Artifact URI","s3"], objecturi:["Object URI","s3"], storageuri:["Storage URI","s3"]
};
export function extractContext(value:unknown):ContextField[]{
 if(typeof value==="string"){try{value=JSON.parse(value)}catch{return []}}
 const out:ContextField[]=[];let visited=0;
 function walk(v:unknown,path:string,depth:number){
  if(!v||typeof v!=="object"||Array.isArray(v)||depth>4||visited++>200||out.length>=24)return;
  for(const [k,x] of Object.entries(v)){
   if(out.length>=24)break;
   const normalized=k.toLowerCase().replace(/[-_]/g,"");const field=Object.hasOwn(names,normalized)?names[normalized]:undefined;const p=path?path+"."+k:k;
   if(field&&(typeof x==="string"||typeof x==="number")&&String(x).length<=512&&String(x).trim()){
    out.push({label:field[0],value:String(x),kind:field[1],path:p});
   }else if(typeof x==="string"&&x.startsWith("s3://")&&x.length<=2048){out.push({label:"S3 reference",value:x,kind:"s3",path:p});}
   if(x&&typeof x==="object"&&!Array.isArray(x))walk(x,p,depth+1);
  }
 }
 walk(value,"",0);return out;
}
export function messageAttributes(message:Record<string,unknown>):Record<string,string>{
 const raw=message.Attributes??message.Attribute;const out:Record<string,string>={};
 if(Array.isArray(raw)){for(const a of raw){if(a&&typeof a.Name==="string"&&a.Value!=null)out[a.Name]=String(a.Value)}}
 else if(raw&&typeof raw==="object"){for(const [k,v] of Object.entries(raw)){if(typeof v==="string"||typeof v==="number")out[k]=String(v)}}
 else if(raw&&typeof raw==="string"){try{return messageAttributes({Attributes:JSON.parse(raw)})}catch{}}
 return out;
}
export function epochDate(value:unknown,unit:"seconds"|"milliseconds"):string|undefined{
 if((typeof value!=="string"&&typeof value!=="number")||!/^\d+$/.test(String(value)))return;
 const n=Number(value)*(unit==="seconds"?1000:1);if(!Number.isFinite(n)||n<=0)return;
 const d=new Date(n);return Number.isNaN(d.getTime())?undefined:d.toISOString();
}
export function s3Link(uri:string):string|undefined{
 const m=/^s3:\/\/([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])\/(.+)$/.exec(uri);
 return m?resourceLink({tab:"s3",bucket:m[1],key:m[2]}):undefined;
}
export function resourceLink(params:Record<string,string>):string{return "/#"+new URLSearchParams(params).toString()}
export function readLocation(hash:string){const p=new URLSearchParams(hash.replace(/^#/,""));return {tab:p.get("tab")==="sqs"?"sqs":p.get("tab")==="health"?"health":p.get("tab")==="databases"?"databases":"s3",bucket:p.get("bucket")??"",key:p.get("key")??"",queue:p.get("queue")??"",region:p.get("region")??"",search:p.get("search")??""};}

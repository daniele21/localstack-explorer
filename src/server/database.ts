import { SKILL_ENGINE_PROFILE,SKILL_ENGINE_DATABASE,SKILL_PAGE_SIZE,SKILL_MAX_PAGE,skillCatalogSQL,findSkillTable,skillPageSQL,skillDetailSQL,skillPreviewColumns,type SkillTable } from "./skill-engine";
import { execFile } from "node:child_process";
import {collectAssociations,associationsCSV,checkedExportPage,EXPORT_PAGE,EXPORT_MAX_ROWS,EXPORT_MAX_BYTES,type Association} from "./association-export";
import {createReadActivity,countResultRows,type ReadOperation} from "./read-activity";
import { promisify } from "node:util";
import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { homedir } from "node:os";
import { join } from "node:path";
const exec=promisify(execFile);
const PAGE=50;
export type Dataset="job-titles"|"units";
type Profile={kind?:"skill-engine";id:string;label:string;port:number;database:string;user:string;password:string;sslmode:"prefer"|"require"|"disable"|"verify-full";tlsHost?:string;tlsCA?:string};
export function parseProfile(value:unknown):Profile {
 if(!value||typeof value!=="object")throw Error("Invalid database profile");
 const {id,label,url,kind}=value as Record<string,unknown>;
 if(typeof id!=="string"||! /^[a-zA-Z0-9_-]{1,60}$/.test(id)||typeof label!=="string"||!label.trim()||label.length>100||typeof url!=="string")throw Error("Invalid database profile");
 let u:URL;try{u=new URL(url)}catch{throw Error("Invalid PostgreSQL connection URL");}
 if(!["postgres:","postgresql:"].includes(u.protocol)||!["localhost","127.0.0.1"].includes(u.hostname)||u.hash)throw Error("Database profiles must use a PostgreSQL loopback endpoint or local tunnel");
 const port=Number(u.port||5432);let database:string,user:string,password:string;try{database=decodeURIComponent(u.pathname.slice(1));user=decodeURIComponent(u.username);password=decodeURIComponent(u.password)}catch{throw Error("Invalid database URL encoding");}
 const sslmode=u.searchParams.get("sslmode")??"prefer";
 if(!Number.isInteger(port)||port<1||port>65535||! /^[a-zA-Z0-9_.-]+$/.test(database)||! /^[a-zA-Z0-9_.-]+$/.test(user)||!["prefer","require","disable"].includes(sslmode)||[...u.searchParams.keys()].some(k=>k!=="sslmode")||u.searchParams.getAll("sslmode").length>1)throw Error("Invalid database connection settings");
 if(kind!==undefined&&(kind!=="skill-engine"||id!==SKILL_ENGINE_PROFILE||database!==SKILL_ENGINE_DATABASE||sslmode!=="disable"))throw Error("Invalid local Skill Engine profile");
 return {id,label,port,database,user,password,sslmode:sslmode as Profile["sslmode"],...(kind==="skill-engine"?{kind}: {})};
}
// Managed provider protocol v2: the transport URL is still loopback only.
export function verifiedManagedProfile(value:unknown,tlsHost:unknown,ca=process.env.EXPLORER_RDS_CA??join(homedir(),".config","infralens","rds-ca.pem")):Profile{
 const p=parseProfile(value);
 if(p.kind||p.sslmode!=="require"||typeof tlsHost!=="string"||tlsHost.length>253||! /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+rds\.amazonaws\.com$/i.test(tlsHost))throw Error("Managed provider must supply an approved RDS TLS hostname.");
 if(!isAbsolute(ca))throw Error("RDS CA path must be absolute.");
 try{const st=statSync(ca);if(!st.isFile()||st.size===0)throw Error();}catch{throw Error("RDS CA bundle missing. Install the approved CA before connecting.");}
 return {...p,sslmode:"verify-full",tlsHost,tlsCA:ca};
}
export function readProfiles(env:NodeJS.ProcessEnv=process.env){
 let raw:unknown;try{raw=env.EXPLORER_DATABASES_JSON?JSON.parse(env.EXPLORER_DATABASES_JSON):[]}catch{throw Error("Invalid EXPLORER_DATABASES_JSON");}
 if(!Array.isArray(raw)||raw.length>30)throw Error("EXPLORER_DATABASES_JSON must be an array of at most 30 profiles");
 if(env.EXPLORER_DATABASE_URL)raw.push({id:"local",label:env.EXPLORER_TENANT??"Local database",url:env.EXPLORER_DATABASE_URL});
 const profiles=raw.map(parseProfile);
 if(new Set(profiles.map(p=>p.id)).size!==profiles.length)throw Error("Duplicate database profile ID");
 return profiles;
}
export function dataset(value:string):Dataset{
 if(value!=="job-titles"&&value!=="units")throw Error("Unknown dataset");
 return value;
}
function boundedInt(value:string,maximum:number){
 if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)>maximum)throw Error("Invalid numeric filter");
 return Number(value);
}
// Only fixed SELECT templates. The search string becomes a hex literal, never SQL syntax.
function searchLiteral(value:string){
 if(value.length>160)throw Error("Search is too long");
 return "convert_from(decode('"+Buffer.from(value,"utf8").toString("hex")+"','hex'),'UTF8')";
}
const titles="public.job_title",units="public.organizational_unit",links="public.organizational_unit_job_title";
const titleFields="j.id,j.name,j.customer_id,j.created_at,j.updated_at,j.confirmed_at";
const unitFields="u.id,u.name,u.parent_id,u.category_id,u.is_core_business,u.created_at,u.updated_at";
export const overviewSQL=`SELECT json_build_object('database',current_database(),'readOnly',current_setting('transaction_read_only')='on','jobTitles',(SELECT count(*) FROM ${titles} WHERE deleted_at IS NULL),'units',(SELECT count(*) FROM ${units}),'lastJobTitleUpdate',(SELECT max(updated_at) FROM ${titles} WHERE deleted_at IS NULL),'lastUnitUpdate',(SELECT max(updated_at) FROM ${units}))`;
export function recordsSQL(kind:Dataset,query:string,page:string){
 const offset=boundedInt(page,10000)*PAGE;
 const needle=searchLiteral(query);
 if(kind==="job-titles")return `WITH filtered AS (SELECT ${titleFields} FROM ${titles} j WHERE j.deleted_at IS NULL AND (strpos(lower(j.name),lower(${needle}))>0 OR ${needle}='')), page AS (SELECT * FROM filtered ORDER BY name,id LIMIT ${PAGE} OFFSET ${offset}) SELECT json_build_object('total',(SELECT count(*) FROM filtered),'rows',coalesce((SELECT json_agg(x ORDER BY x.name,x.id) FROM (SELECT p.*,(SELECT count(*) FROM ${links} l WHERE l.job_title_id=p.id) AS related_count FROM page p)x),'[]'::json))`;
 return `WITH filtered AS (SELECT ${unitFields},parent.name AS parent_name FROM ${units} u LEFT JOIN ${units} parent ON parent.id=u.parent_id WHERE strpos(lower(u.name),lower(${needle}))>0 OR ${needle}=''), page AS (SELECT * FROM filtered ORDER BY name,id LIMIT ${PAGE} OFFSET ${offset}) SELECT json_build_object('total',(SELECT count(*) FROM filtered),'rows',coalesce((SELECT json_agg(x ORDER BY x.name,x.id) FROM (SELECT p.*,(SELECT count(*) FROM ${links} l JOIN ${titles} j ON j.id=l.job_title_id AND j.deleted_at IS NULL WHERE l.unit_id=p.id) AS related_count FROM page p)x),'[]'::json))`;
}
export function detailSQL(kind:Dataset,rawId:string){
 const id=boundedInt(rawId,2147483647);
 if(kind==="job-titles")return `SELECT json_build_object('record',(SELECT row_to_json(x) FROM (SELECT ${titleFields} FROM ${titles} j WHERE j.id=${id} AND j.deleted_at IS NULL)x),'related',coalesce((SELECT json_agg(x ORDER BY x.name,x.id) FROM (SELECT u.id,u.name FROM ${links} l JOIN ${units} u ON u.id=l.unit_id WHERE l.job_title_id=${id} ORDER BY u.name,u.id LIMIT 200)x),'[]'::json),'relatedTotal',(SELECT count(*) FROM ${links} l WHERE l.job_title_id=${id}))`;
 return `SELECT json_build_object('record',(SELECT row_to_json(x) FROM (SELECT ${unitFields},parent.name AS parent_name FROM ${units} u LEFT JOIN ${units} parent ON parent.id=u.parent_id WHERE u.id=${id})x),'related',coalesce((SELECT json_agg(x ORDER BY x.name,x.id) FROM (SELECT j.id,j.name FROM ${links} l JOIN ${titles} j ON j.id=l.job_title_id AND j.deleted_at IS NULL WHERE l.unit_id=${id} ORDER BY j.name,j.id LIMIT 200)x),'[]'::json),'relatedTotal',(SELECT count(*) FROM ${links} l JOIN ${titles} j ON j.id=l.job_title_id AND j.deleted_at IS NULL WHERE l.unit_id=${id}),'children',coalesce((SELECT json_agg(x ORDER BY x.name,x.id) FROM (SELECT id,name FROM ${units} WHERE parent_id=${id} ORDER BY name,id LIMIT 200)x),'[]'::json))`;
}
export const managedOverviewSQL="SELECT json_build_object('database',current_database(),'readOnly',current_setting('transaction_read_only')='on')";
export const MANAGED_MAX_PAGE=19;
export function managedRecordsSQL(kind:Dataset,query:string,page:string){
 if(query)throw Error("Remote search is limited to the visible page.");
 const offset=boundedInt(page,MANAGED_MAX_PAGE)*PAGE;
 const fields=kind==="job-titles"?titleFields:unitFields;
 const table=kind==="job-titles"?titles+" j WHERE j.deleted_at IS NULL":units+" u";
 return `SELECT json_build_object('rows',coalesce(json_agg(x ORDER BY x.id),'[]'::json)) FROM (SELECT ${fields} FROM ${table} ORDER BY id LIMIT 51 OFFSET ${offset}) x`;
}
export function managedDetailSQL(kind:Dataset,rawId:string){
 const id=boundedInt(rawId,2147483647);
 // No exact counts or unbounded aggregates. Existing detail shape is preserved.
 return detailSQL(kind,rawId)
  .replace(/LIMIT 200/g,"LIMIT 51")
  .replace(kind==="job-titles"?`(SELECT count(*) FROM ${links} l WHERE l.job_title_id=${id})`:`(SELECT count(*) FROM ${links} l JOIN ${titles} j ON j.id=l.job_title_id AND j.deleted_at IS NULL WHERE l.unit_id=${id})`,"null");
}
export function managedAssociationsSQL(page:string){
 const offset=boundedInt(page,MANAGED_MAX_PAGE)*PAGE;
 return `SELECT json_build_object('rows',coalesce(json_agg(x ORDER BY x."unitId",x."jobId"),'[]'::json)) FROM (SELECT u.id AS "unitId",j.id AS "jobId",u.name AS unit,j.name AS job FROM ${links} l JOIN ${units} u ON u.id=l.unit_id JOIN ${titles} j ON j.id=l.job_title_id WHERE j.deleted_at IS NULL ORDER BY l.unit_id,l.job_title_id LIMIT 51 OFFSET ${offset}) x`;
}
// Keyset pagination, not OFFSET: no exact counts, fixed projection and bounded lookahead.
export function fullAssociationsSQL(after?:Pick<Association,"unitId"|"jobId">){
 const cursor=after?" AND (l.unit_id,l.job_title_id) > ("+boundedInt(String(after.unitId),2147483647)+","+boundedInt(String(after.jobId),2147483647)+")":"";
 return `SELECT json_build_object('rows',coalesce(json_agg(x ORDER BY x."unitId",x."jobId"),'[]'::json)) FROM (SELECT u.id AS "unitId",j.id AS "jobId",u.name AS unit,j.name AS job FROM ${links} l JOIN ${units} u ON u.id=l.unit_id JOIN ${titles} j ON j.id=l.job_title_id WHERE j.deleted_at IS NULL${cursor} ORDER BY l.unit_id,l.job_title_id LIMIT ${EXPORT_PAGE+1}) x`;
}
export type OrganizationDataset="units"|"job-titles"|"associations";
export function organizationPageSQL(kind:string,rawAfter?:string,rawJob?:string){
 if(kind==="associations"){
  if((rawAfter===undefined)!==(rawJob===undefined))throw Error("Incomplete association cursor");
  return fullAssociationsSQL(rawAfter===undefined?undefined:{unitId:boundedInt(rawAfter,2147483647),jobId:boundedInt(rawJob!,2147483647)});
 }
 if(rawJob!==undefined||!["units","job-titles"].includes(kind))throw Error("Unknown organization dataset or cursor");
 const after=rawAfter===undefined?undefined:boundedInt(rawAfter,2147483647);
 const isUnit=kind==="units",alias=isUnit?"u":"j";
 const fields=isUnit?"u.id,u.name,u.parent_id,u.is_core_business":"j.id,j.name,j.confirmed_at";
 const where=[...(!isUnit?["j.deleted_at IS NULL"]:[]),...(after===undefined?[]:[alias+".id > "+after])];
 return `SELECT json_build_object('rows',coalesce(json_agg(x ORDER BY x.id),'[]'::json)) FROM (SELECT ${fields} FROM ${isUnit?units:titles} ${alias}${where.length?" WHERE "+where.join(" AND "):""} ORDER BY ${alias}.id LIMIT ${EXPORT_PAGE+1}) x`;
}
export function createDatabaseBrowser(profiles=readProfiles(),binary=process.env.EXPLORER_PSQL??"psql",strict=false){
 let tail:Promise<unknown>=Promise.resolve(),pending=0,used=0;
 const controller=new AbortController();
 const activity=createReadActivity();
 // One browser per managed lease. At most 60 admitted reads, each capped at 512 KiB stdout.
 const cache=new Map<string,{value:any;bytes:number;id:string;operation:ReadOperation}>();
 const inFlight=new Map<string,Promise<any>>();
 let cacheBytes=0,cacheHits=0,coalesced=0;
 let exporting=false;
 const completedExports=new Map<string,{count:number;csv:string}>();
 function guarded(id:string,sql:string,operation:ReadOperation){
  if(!strict)return run(id,sql);
  const block=(message:string):never=>{activity.finish(operation,"blocked");throw Error(message);};
  if(controller.signal.aborted)block("Session closed.");
  // Generated SQL canonicalizes numeric filters; profile ID prevents cross-profile reuse.
  const key=JSON.stringify([id,sql]);
  const cached=cache.get(key);
  if(cached){cacheHits++;activity.finish(operation,"cached");return Promise.resolve(structuredClone(cached.value));}
  const existing=inFlight.get(key);
  if(existing){coalesced++;activity.finish(operation,"coalesced");return existing.then(value=>{controller.signal.throwIfAborted();return structuredClone(value);});}
  if(used>=60)block("Session query budget reached. Disconnect and reconnect only if needed.");
  if(pending>=2)block("Another database request is active. Try again after it completes.");
  used++;pending++;
  const job=tail.then(async()=>{
   if(controller.signal.aborted){activity.finish(operation,"cancelled");throw Error("Session closed.");}
   activity.start();const start=performance.now();
   try{
    let size=0;
    const value=await run(id,sql,(result,bytes)=>{size=bytes;activity.finish(operation,"completed",Math.round(performance.now()-start),countResultRows(result),bytes);});
    controller.signal.throwIfAborted();
    if(cache.size<60&&cacheBytes+size<=32*1024*1024){cache.set(key,{value,bytes:size,id,operation});cacheBytes+=size;}
    return value;
   }
   catch(error){activity.finish(operation,controller.signal.aborted?"cancelled":"failed",Math.round(performance.now()-start));throw error;}
  });
  const tracked=job.finally(()=>{pending--;inFlight.delete(key);});
  inFlight.set(key,tracked);tail=tracked.catch(()=>{});
  return tracked.then(value=>{controller.signal.throwIfAborted();return structuredClone(value);});
 }
 async function run(id:string,sql:string,onResult?:(result:unknown,bytes:number)=>void){
  const p=profiles.find(x=>x.id===id);
  if(!p)throw Error("Unknown database profile. Configure an explicit local connection first.");
  // Credentials are passed only to the child environment, never the command line or browser.
  // Ignore ambient PostgreSQL service, host and startup configuration.
  const env:NodeJS.ProcessEnv={PATH:process.env.PATH??"/usr/bin:/bin",PGHOST:p.tlsHost??"127.0.0.1",PGHOSTADDR:"127.0.0.1",PGPORT:String(p.port),PGDATABASE:p.database,PGUSER:p.user,PGPASSWORD:p.password,PGSSLMODE:p.sslmode,PGPASSFILE:"/dev/null",PGSERVICEFILE:"/dev/null",PGCONNECT_TIMEOUT:strict?"8":"4",PGCLIENTENCODING:"UTF8",PGAPPNAME:"localstack-explorer-readonly",PGOPTIONS:strict?"-c default_transaction_read_only=on -c statement_timeout=3000 -c lock_timeout=500 -c idle_in_transaction_session_timeout=5000 -c search_path=pg_catalog,public":"-c default_transaction_read_only=on -c statement_timeout=6000 -c lock_timeout=1500 -c search_path=pg_catalog,public"};
  if(p.tlsCA)env.PGSSLROOTCERT=p.tlsCA;
  if(p.tlsHost){env.PGGSSENCMODE="disable";env.PGSSLSNI="1";}
  try{
   const {stdout}=await exec(binary,["-X","-q","-A","-t","-w","-v","ON_ERROR_STOP=1","-c","BEGIN READ ONLY; "+sql+"; COMMIT;"],{env,signal:controller.signal,timeout:strict?13000:14000,maxBuffer:strict?512*1024:2*1024*1024});
   const result=JSON.parse(stdout.trim());onResult?.(result,Buffer.byteLength(stdout,"utf8"));return result;
  }catch(e){
   const err=e as {code?:unknown;stderr?:string;killed?:boolean};
   if(err.code==="ENOENT")throw Error("PostgreSQL client (psql) not found. Install libpq and add it to PATH.");
   if(err.killed)throw Error("Database request timed out.");
   const msg=err.stderr??"";
   if(/certificate|SSL is not enabled|server does not support SSL/i.test(msg))throw Error("Database TLS identity verification failed. Check the approved CA and endpoint.");
   if(/password authentication failed|no password supplied/i.test(msg))throw Error("Database authentication failed. Check the configured credentials.");
   if(/does not exist|undefined column|undefined table/i.test(msg))throw Error("Expected Talentware database tables or columns are missing. Check the selected database and schema.");
   if(/permission denied/i.test(msg))throw Error("The database role does not have permission to read the requested data.");
   if(/connection refused|timeout expired|could not connect|server closed/i.test(msg))throw Error("Database is unreachable. Check the local port or active tunnel.");
   throw Error("Database query failed. Check the selected connection and read permissions.");
  }
 }
 async function exportAllAssociations(id:string,signal:AbortSignal){
  if(!strict||controller.signal.aborted)throw Error("Active managed session required.");
  signal.throwIfAborted();
  const p=profiles.find(x=>x.id===id);if(!p)throw Error("Unknown profile");
  const cached=completedExports.get(id);
  if(cached){cacheHits++;activity.finish("associations-export","cached");return cached;}
  if(exporting)throw Error("An export is already running.");
  exporting=true;
  const started=Date.now();
  const rows:Association[]=[];
  let after:Pick<Association,"unitId"|"jobId">|undefined;
  let estimatedBytes=0;
  try{
   for(;;){
    signal.throwIfAborted();controller.signal.throwIfAborted();
    if(Date.now()-started>90000)throw Error("Export time limit reached. No partial CSV was produced.");
    const result=await guarded(id,fullAssociationsSQL(after),"associations-export");
    signal.throwIfAborted();controller.signal.throwIfAborted();
    const page=checkedExportPage(result,after);
    const batch=page.slice(0,EXPORT_PAGE);
    if(rows.length+batch.length>EXPORT_MAX_ROWS||(rows.length+batch.length===EXPORT_MAX_ROWS&&page.length>EXPORT_PAGE))throw Error("Export exceeds the 20,000 association safety limit. No partial CSV was produced.");
    // Conservative UTF-8/escaping estimate; also enforce exact serialized size below.
    for(const row of batch)estimatedBytes+=2*(Buffer.byteLength(p.label)+Buffer.byteLength(row.unit)+Buffer.byteLength(row.job))+16;
    if(estimatedBytes>EXPORT_MAX_BYTES*2)throw Error("Export exceeds the 8 MiB CSV safety limit. No partial CSV was produced.");
    rows.push(...batch);
    if(page.length<=EXPORT_PAGE)break;
    after=batch.at(-1)!;
   }
   const csv=associationsCSV(p.label,rows);
   if(Buffer.byteLength(csv)>EXPORT_MAX_BYTES)throw Error("Export exceeds the 8 MiB CSV safety limit. No partial CSV was produced.");
   const result={count:rows.length,csv};
   // One completed export in memory per lease; never persist files server-side.
   completedExports.clear();completedExports.set(id,result);
   return result;
  }finally{exporting=false;}
 }
 function requireSkillProfile(id:string){
  if(strict||!profiles.some(p=>p.id===id&&p.kind==="skill-engine"))throw Error("Explicit local Skill Engine profile required");
 }
 async function skillCatalog(id:string){
  requireSkillProfile(id);
  const result=await run(id,skillCatalogSQL);
  if(result.database!==SKILL_ENGINE_DATABASE||result.readOnly!==true||!Array.isArray(result.tables))throw Error("Invalid local Skill Engine catalog");
  return result as {database:string;readOnly:boolean;tables:SkillTable[]};
 }
 async function skillTable(id:string,schema:string,table:string){
  return findSkillTable((await skillCatalog(id)).tables,schema,table);
 }
 return {
  skillCatalog,
  skillPage:async(id:string,schema:string,name:string,page:string)=>{
   const table=await skillTable(id,schema,name);
   const result=await run(id,skillPageSQL(table,page));
   return {columns:skillPreviewColumns(table),rows:result.rows.slice(0,SKILL_PAGE_SIZE),hasMore:result.rows.length>SKILL_PAGE_SIZE&&Number(page)<SKILL_MAX_PAGE};
  },
  skillDetail:async(id:string,schema:string,name:string,page:string,index:string,fingerprint:string)=>{
   const table=await skillTable(id,schema,name);
   const result=await run(id,skillDetailSQL(table,page,index,fingerprint));
   if(!result.record)throw Error("Record changed or is no longer available. Refresh the table.");
   return result.record;
  },
  exportAllAssociations,
  organizationPage:async(id:string,kind:string,after?:string,afterJob?:string)=>{
   if(!strict||controller.signal.aborted)throw Error("Active managed session required.");
   const sql=organizationPageSQL(kind,after,afterJob);
   const result=await guarded(id,sql,kind==="associations"?"associations-export":"organization-index");
   if(!Array.isArray(result?.rows)||result.rows.length>EXPORT_PAGE+1)throw Error("Invalid organization page");
   let previous=after===undefined?-1:Number(after);
   const rows=kind==="associations"?checkedExportPage(result,after===undefined?undefined:{unitId:Number(after),jobId:Number(afterJob)}):result.rows;
   if(kind!=="associations")for(const r of rows){
    if(!r||!Number.isSafeInteger(r.id)||r.id<=previous||r.id>2147483647||typeof r.name!=="string"||(kind==="units"&&r.parent_id!=null&&(!Number.isSafeInteger(r.parent_id)||r.parent_id<0||r.parent_id>2147483647)))throw Error("Invalid organization row");
    previous=r.id;
   }
   const batch=rows.slice(0,EXPORT_PAGE),last=batch.at(-1);
   return {rows:batch,hasMore:rows.length>EXPORT_PAGE,...(last?{next:kind==="associations"?{after:String(last.unitId),afterJob:String(last.jobId)}:{after:String(last.id)}}:{})};
  },
  profiles:()=>profiles.map(({id,label,port,database,sslmode,kind})=>({id,label,port,database,sslmode,...(kind?{kind}:{})})),
  overview:(id:string)=>guarded(id,strict?managedOverviewSQL:overviewSQL,"overview"),
  records:async(id:string,kind:Dataset,query:string,page:string)=>{const result=await guarded(id,strict?managedRecordsSQL(kind,query,page):recordsSQL(kind,query,page),kind==="job-titles"?"job-titles-page":"units-page");return strict?{rows:result.rows.slice(0,PAGE),hasMore:result.rows.length>PAGE&&Number(page)<MANAGED_MAX_PAGE}:result;},
  detail:async(id:string,kind:Dataset,record:string)=>{const result=await guarded(id,strict?managedDetailSQL(kind,record):detailSQL(kind,record),kind==="job-titles"?"job-title-detail":"unit-detail");return strict?{...result,relatedMore:result.related.length>PAGE,related:result.related.slice(0,PAGE),childrenMore:(result.children?.length??0)>PAGE,children:result.children?.slice(0,PAGE)}:result;},
  associations:async(id:string,page:string)=>{if(!strict)throw Error("Managed session required.");const result=await guarded(id,managedAssociationsSQL(page),"associations-page");return {rows:result.rows.slice(0,PAGE),hasMore:result.rows.length>PAGE&&Number(page)<MANAGED_MAX_PAGE,limitReached:result.rows.length>PAGE&&Number(page)===MANAGED_MAX_PAGE};},
  exportAssociations:(id:string)=>{if(!strict||controller.signal.aborted)throw Error("Active managed session required.");const p=profiles.find(x=>x.id===id);if(!p)throw Error("Unknown profile");const rows=collectAssociations([...cache.values()].filter(e=>e.id===id));return {count:rows.length,csv:associationsCSV(p.label,rows)};},
  shutdown:async()=>{controller.abort();cache.clear();completedExports.clear();cacheBytes=0;inFlight.clear();await tail;},
  usage:()=>({queries:used,maxQueries:60,pending,cacheHits,coalesced,cacheEntries:cache.size,cacheBytes,...activity.snapshot()})
 };
}

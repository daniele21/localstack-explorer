import { execFile,spawn,type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join,isAbsolute } from "node:path";
import { createDatabaseBrowser,verifiedManagedProfile } from "./database";
const exec=promisify(execFile);
const validId=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,60}$/.test(x);
export type AuthMode="reader"|"application-readonly";
export type CatalogTenant={id:string;label:string;available:boolean;reason?:string;mode?:"platform"|"dedicated";authMode?:AuthMode};
export function parseCatalog(value:unknown):CatalogTenant[]{
 if(!Array.isArray(value)||value.length>1000)throw Error("Invalid tenant provider catalog");
 const seen=new Set<string>();
 return value.map(v=>{
  if(!v||typeof v!=="object"||!validId(v.id)||seen.has(v.id)||typeof v.label!=="string"||!v.label.trim()||v.label.length>120||typeof v.available!=="boolean")throw Error("Invalid tenant provider entry");
  if(v.authMode!==undefined&&v.authMode!=="reader"&&v.authMode!=="application-readonly")throw Error("Invalid authentication mode");
  seen.add(v.id);return {id:v.id,label:v.label,available:v.available,...(v.mode==="platform"||v.mode==="dedicated"?{mode:v.mode}:{}),...(v.authMode?{authMode:v.authMode as AuthMode}:{}),...(typeof v.reason==="string"?{reason:v.reason.slice(0,200)}:{})};
 }).sort((a,b)=>a.label.localeCompare(b.label));
}
const checkIds=["profile","identity","rds","reader","ca","transport","iam","postgres","approval"] as const;
const checkMessages:Record<string,string[]>={profile:["Local profile found","Local profile missing"],identity:["Account matches catalog","Account mismatch","Skipped: profile unavailable"],rds:["Existing RDS instance available","RDS unavailable or endpoint unsupported","Skipped: account identity not verified"],reader:["Reader secret metadata found; contents and role not verified","Expected reader secret not found or scheduled for deletion","Application credential metadata found; database write privileges not excluded","Expected application credential unavailable","Skipped: account identity not verified"],ca:["Local CA bundle presence only; TLS handshake not attempted"],transport:["Platform transport not qualified; no tunnel attempted","Approved transport requires separate review; no tunnel attempted","Platform NAT route and RDS ingress metadata matched; connectivity not tested","Platform NAT route or RDS ingress metadata did not match"],iam:["Effective IAM privileges not verified"],postgres:["Role privileges and TLS handshake not verified; no database connection attempted"],approval:["Local configuration exists; not a rollout approval","No local reader policy configured"]};
export function parseAccessReport(value:unknown,id:string){
 const v=value as Record<string,any>|null;
 if(!v||v.id!==id||!["platform","dedicated"].includes(v.mode)||v.connectAllowed!==false||!Number.isSafeInteger(v.checkedAt)||!Array.isArray(v.checks)||v.checks.length!==checkIds.length)throw Error("Invalid qualification report");
 const checks=checkIds.map(key=>{
  const c=v.checks.filter((x:any)=>x?.id===key);
  if(c.length!==1||!["pass","blocked","unknown"].includes(c[0].status))throw Error("Invalid qualification check");
  const x=c[0];
  const message=checkMessages[key]?.includes(x.message)?x.message:"Metadata check unavailable or not permitted";
  return {id:key,status:x.status as "pass"|"blocked"|"unknown",message};
 });
 return {id,mode:v.mode as "platform"|"dedicated",checkedAt:v.checkedAt as number,connectAllowed:false as const,checks};
}
export function providerPath(env=process.env){
 const preferred=join(homedir(),".config","infralens","tenant-provider");
 const legacy=join(homedir(),".config","localstack-explorer","tenant-provider");
 const p=env.EXPLORER_TENANT_PROVIDER??(existsSync(preferred)?preferred:legacy);
 if(!isAbsolute(p))throw Error("Tenant provider path must be absolute");
 return existsSync(p)?p:undefined;
}
const isAlive=(c:ChildProcess)=>c.exitCode===null&&c.signalCode===null&&!!c.pid;
async function stopChild(c:ChildProcess){
 c.stdin?.end();
 if(!isAlive(c))return;
 await new Promise<void>(resolve=>{
  let timer:ReturnType<typeof setTimeout>;
  const done=()=>{clearTimeout(timer);c.off("close",done);resolve();};
  c.once("close",done);
  timer=setTimeout(()=>{if(isAlive(c))c.kill("SIGTERM");timer=setTimeout(()=>{if(isAlive(c))c.kill("SIGKILL");done();},3000);},5000);
 });
}
const timingKeys=["discoveryMs","identityMs","transportMs","credentialMs","preflightMs","providerTotalMs"] as const;
export type ProviderTiming=Partial<Record<typeof timingKeys[number],number>>;
export function parseProviderTiming(value:unknown):ProviderTiming{
 const out:ProviderTiming={};
 if(!value||typeof value!=="object")return out;
 const v=value as Record<string,unknown>;
 for(const key of timingKeys){const n=v[key];if(typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=180000)out[key]=Math.round(n);}
 return out;
}
type ConnectionTiming=ProviderTiming&{catalogMs:number;overviewMs:number;totalMs:number;topologyCacheHit?:boolean};
type Session={id:string;authMode:AuthMode;connectionTiming:ConnectionTiming;token:string;child:ChildProcess;browser:ReturnType<typeof createDatabaseBrowser>;timer?:ReturnType<typeof setTimeout>;deadline:number;startedAt:number;idleDeadline:number};
export function createTenantProvider(path=providerPath(),binary=process.env.EXPLORER_PSQL??"psql"){
 let current:Session|undefined;
 let pending:ChildProcess|undefined;
 let busy=false;
 let catalog:CatalogTenant[]=[];
 let catalogAt=0;
 let catalogPromise:Promise<CatalogTenant[]>|undefined;
 const ttl=2*60_000;
 let closing:Promise<void>|undefined;
 const accessCache=new Map<string,{at:number;report:ReturnType<typeof parseAccessReport>}>();
 let inspection:{id:string;promise:Promise<ReturnType<typeof parseAccessReport>>}|undefined;
 function touch(s:Session){
  clearTimeout(s.timer);
  s.idleDeadline=Math.min(s.deadline,Date.now()+ttl);
  s.timer=setTimeout(()=>{if(current===s)void close(s.token);},Math.min(ttl,Math.max(0,s.deadline-Date.now())));s.timer.unref();
 }
 async function list(force=false){
  if(!path)return [];
  if(!force&&Date.now()-catalogAt<15*60_000)return catalog;
  if(catalogPromise)return catalogPromise;
  catalogPromise=(async()=>{
   try{
    const {stdout}=await exec(path,["list"],{timeout:75000,maxBuffer:512*1024,windowsHide:true});
    catalog=parseCatalog(JSON.parse(stdout));catalogAt=Date.now();return catalog;
   }catch{catalog=[];catalogAt=0;throw Error("Tenant discovery failed. Check the installed provider and your local authentication.");}
  })();
  try{return await catalogPromise;}finally{catalogPromise=undefined;}
 }
 async function inspect(id:string){
  if(!path||!validId(id))throw Error("Unknown tenant provider or tenant");
  const cached=accessCache.get(id);
  if(cached&&Date.now()-cached.at<15*60_000)return cached.report;
  if(inspection){if(inspection.id===id)return inspection.promise;throw Error("Another tenant check is running.");}
  if(busy||current||closing)throw Error("Disconnect the active tenant before running access checks.");
  const promise=(async()=>{
   if(!(await list()).some(t=>t.id===id))throw Error("Unknown tenant in catalog");
   try{
    const {stdout}=await exec(path,["inspect",id],{timeout:90000,maxBuffer:16384,windowsHide:true});
    const report=parseAccessReport(JSON.parse(stdout),id);
    if(accessCache.size>=100)accessCache.delete(accessCache.keys().next().value!);
    accessCache.set(id,{at:Date.now(),report});return report;
   }catch{throw Error("Access checks unavailable. Update the provider and check AWS login.");}
  })();
  inspection={id,promise};
  try{return await promise;}finally{inspection=undefined;}
 }
 async function close(token?:string){
  if(closing)await closing;
  if(!current||token&&token!==current.token)return;
  const s=current;current=undefined;clearTimeout(s.timer);
  closing=(async()=>{await s.browser.shutdown();await stopChild(s.child);})();
  try{await closing;}finally{closing=undefined;}
 }
 async function connect(id:string,signal?:AbortSignal,applicationAcknowledged=false){
  if(!path||!validId(id))throw Error("Unknown tenant provider or tenant");
  if(busy||inspection)throw Error("Another tenant connection or check is running. Try again.");
  busy=true;
  const started=performance.now();
  let child:ChildProcess|undefined;
  try{
   const catalogStarted=performance.now();
   const entry=(await list()).find(x=>x.id===id&&x.available);
   const catalogMs=Math.round(performance.now()-catalogStarted);
   if(!entry)throw Error("Tenant is not available in the discovered catalog");
   const authMode=entry.authMode??"reader";
   if(authMode==="application-readonly"&&!applicationAcknowledged)throw Error("Explicit application credential acknowledgment required");
   if(signal?.aborted)throw Error("Connection cancelled");
   await close();
   child=spawn(path,["connect",id,...(authMode==="application-readonly"?["--application-readonly"]:[])],{stdio:["pipe","pipe","pipe"],windowsHide:true});
   const c=child;pending=c;
   c.stdin?.on("error",()=>{});c.stderr?.resume(); // Never log provider output or secrets.
   const connection=await new Promise<{url:string;tlsHost:string;timings:ProviderTiming;topologyCacheHit?:boolean}>((resolve,reject)=>{
    let output="";
    const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener("abort",abort);c.stdout?.off("data",data);c.off("exit",exit);};
    const fail=(message:string)=>{cleanup();reject(Error(message));};
    const abort=()=>fail("Connection cancelled");
    const exit=()=>fail("Tenant provider exited before connection. Check authentication and approved network access.");
    const data=(chunk:Buffer)=>{
     output+=chunk.toString("utf8");
     if(output.length>16384){fail("Invalid provider response");return;}
     const i=output.indexOf("\n");if(i<0)return;
     try{
      const v=JSON.parse(output.slice(0,i));
      if(v&&typeof v.error==="string"){fail("Tenant connection unavailable: "+v.error.slice(0,160).replace(/[\r\n]/g," "));return;}
      if(v?.id!==id||typeof v.url!=="string"||typeof v.tlsHost!=="string"||(v.authMode??"reader")!==authMode)throw Error();
      cleanup();resolve({url:v.url,tlsHost:v.tlsHost,timings:parseProviderTiming(v.timings),...(typeof v.topologyCacheHit==="boolean"?{topologyCacheHit:v.topologyCacheHit}:{})});
     }catch{fail("Invalid provider connection response");}
    };
    const timer=setTimeout(()=>fail("Tenant connection timed out"),120000);
    c.once("error",()=>fail("Unable to start tenant provider"));c.once("exit",exit);c.stdout?.on("data",data);signal?.addEventListener("abort",abort,{once:true});if(signal?.aborted)abort();
   });
   c.stdout?.resume();
   if(signal?.aborted||!isAlive(c))throw Error("Tenant connection closed");
   const profile=verifiedManagedProfile({id,label:entry.label,url:connection.url},connection.tlsHost);
   if(authMode==="application-readonly"&&(profile.user!==id.replaceAll("-","")+"_talentware"||profile.database!=="postgres"))throw Error("Unexpected application database identity");
   const browser=createDatabaseBrowser([profile],binary,true);
   const overviewStarted=performance.now();
   const overview=await browser.overview(id);
   const connectionTiming:ConnectionTiming={...connection.timings,catalogMs,overviewMs:Math.round(performance.now()-overviewStarted),totalMs:Math.round(performance.now()-started),topologyCacheHit:connection.topologyCacheHit};
   if(overview?.readOnly!==true||signal?.aborted||!isAlive(c))throw Error("Read-only tenant connection could not be verified");
   const s:Session={id,authMode,connectionTiming,token:randomUUID(),child:c,browser,deadline:Date.now()+15*60_000,startedAt:Date.now(),idleDeadline:0};current=s;pending=undefined;touch(s);
   c.once("close",()=>{if(current===s){current=undefined;clearTimeout(s.timer);void s.browser.shutdown();}});
   return {id,label:entry.label,token:s.token,database:overview.database,authMode};
  }catch(e){if(child)await stopChild(child);throw e;}finally{pending=undefined;busy=false;}
 }
 function browser(id:string,token:string){
  const s=current;
  if(!s||s.id!==id||s.token!==token||!isAlive(s.child)||Date.now()>=s.idleDeadline)throw Error("Tenant session is closed or expired. Connect again.");
  touch(s);return s.browser;
 }
 function activity(id:string,token:string){
  const s=current;
  if(!s||s.id!==id||s.token!==token||!isAlive(s.child)||Date.now()>=s.idleDeadline)return {active:false as const};
  // Pure in-memory snapshot: no touch(), no provider command and no query.
  return {active:true as const,startedAt:s.startedAt,idleDeadline:s.idleDeadline,deadline:s.deadline,tlsVerified:true,readOnlyVerified:true,authMode:s.authMode,connectionTiming:s.connectionTiming,usage:s.browser.usage()};
 }
 return {activity,inspect,catalog:async(force=false)=>({enabled:!!path,tenants:await list(force)}),connect,close,browser,
  shutdown:async()=>{if(pending)await stopChild(pending);await close();}};
}

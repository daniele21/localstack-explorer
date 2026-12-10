import { execFile,spawn,type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join,isAbsolute } from "node:path";
import { createDatabaseBrowser,verifiedManagedProfile } from "./database";
const exec=promisify(execFile);
const validId=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,60}$/.test(x);
export type CatalogTenant={id:string;label:string;available:boolean;reason?:string};
export function parseCatalog(value:unknown):CatalogTenant[]{
 if(!Array.isArray(value)||value.length>1000)throw Error("Invalid tenant provider catalog");
 const seen=new Set<string>();
 return value.map(v=>{
  if(!v||typeof v!=="object"||!validId(v.id)||seen.has(v.id)||typeof v.label!=="string"||!v.label.trim()||v.label.length>120||typeof v.available!=="boolean")throw Error("Invalid tenant provider entry");
  seen.add(v.id);return {id:v.id,label:v.label,available:v.available,...(typeof v.reason==="string"?{reason:v.reason.slice(0,200)}:{})};
 }).sort((a,b)=>a.label.localeCompare(b.label));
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
type Session={id:string;token:string;child:ChildProcess;browser:ReturnType<typeof createDatabaseBrowser>;timer?:ReturnType<typeof setTimeout>;deadline:number;startedAt:number;idleDeadline:number};
export function createTenantProvider(path=providerPath(),binary=process.env.EXPLORER_PSQL??"psql"){
 let current:Session|undefined;
 let pending:ChildProcess|undefined;
 let busy=false;
 let catalog:CatalogTenant[]=[];
 let catalogAt=0;
 let catalogPromise:Promise<CatalogTenant[]>|undefined;
 const ttl=2*60_000;
 let closing:Promise<void>|undefined;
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
 async function close(token?:string){
  if(closing)await closing;
  if(!current||token&&token!==current.token)return;
  const s=current;current=undefined;clearTimeout(s.timer);
  closing=(async()=>{await s.browser.shutdown();await stopChild(s.child);})();
  try{await closing;}finally{closing=undefined;}
 }
 async function connect(id:string,signal?:AbortSignal){
  if(!path||!validId(id))throw Error("Unknown tenant provider or tenant");
  if(busy)throw Error("Another tenant connection is changing. Try again.");
  busy=true;
  let child:ChildProcess|undefined;
  try{
   const entry=(await list()).find(x=>x.id===id&&x.available);
   if(!entry)throw Error("Tenant is not available in the discovered catalog");
   if(signal?.aborted)throw Error("Connection cancelled");
   await close();
   child=spawn(path,["connect",id],{stdio:["pipe","pipe","pipe"],windowsHide:true});
   const c=child;pending=c;
   c.stdin?.on("error",()=>{});c.stderr?.resume(); // Never log provider output or secrets.
   const connection=await new Promise<{url:string;tlsHost:string}>((resolve,reject)=>{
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
      if(v?.id!==id||typeof v.url!=="string"||typeof v.tlsHost!=="string")throw Error();
      cleanup();resolve({url:v.url,tlsHost:v.tlsHost});
     }catch{fail("Invalid provider connection response");}
    };
    const timer=setTimeout(()=>fail("Tenant connection timed out"),120000);
    c.once("error",()=>fail("Unable to start tenant provider"));c.once("exit",exit);c.stdout?.on("data",data);signal?.addEventListener("abort",abort,{once:true});if(signal?.aborted)abort();
   });
   c.stdout?.resume();
   if(signal?.aborted||!isAlive(c))throw Error("Tenant connection closed");
   const profile=verifiedManagedProfile({id,label:entry.label,url:connection.url},connection.tlsHost);
   const browser=createDatabaseBrowser([profile],binary,true);
   const overview=await browser.overview(id);
   if(overview?.readOnly!==true||signal?.aborted||!isAlive(c))throw Error("Read-only tenant connection could not be verified");
   const s:Session={id,token:randomUUID(),child:c,browser,deadline:Date.now()+15*60_000,startedAt:Date.now(),idleDeadline:0};current=s;pending=undefined;touch(s);
   c.once("close",()=>{if(current===s){current=undefined;clearTimeout(s.timer);void s.browser.shutdown();}});
   return {id,label:entry.label,token:s.token,database:overview.database};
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
  return {active:true as const,startedAt:s.startedAt,idleDeadline:s.idleDeadline,deadline:s.deadline,tlsVerified:true,readOnlyVerified:true,usage:s.browser.usage()};
 }
 return {activity,catalog:async(force=false)=>({enabled:!!path,tenants:await list(force)}),connect,close,browser,
  shutdown:async()=>{if(pending)await stopChild(pending);await close();}};
}

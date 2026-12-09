export type ActivityObject={key:string;size:number;modified?:string};
export type ActivityGroup={prefix:string;label:string;id?:string;count:number;bytes:number;oldest?:string;newest?:string;sample?:ActivityObject;recent:ActivityObject[]};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const digest=/^[a-f0-9]{32,128}(?:\.[a-z0-9]+)?$/i;
export function humanize(s:string){return s.replace(/\.[a-z0-9]+$/i,"").replace(/[-_]+/g," ").replace(/\b[a-z]/g,m=>m.toUpperCase());}
export function objectLabel(key:string){
 const parts=key.split("/").filter(Boolean);const file=parts.at(-1)??key;
 if(!digest.test(file))return file;
 const label=parts.slice(0,-1).reverse().find(p=>!uuid.test(p)&&!digest.test(p));
 return label?humanize(label):"Content-addressed object";
}
export function groupKey(key:string){
 const p=key.split("/").filter(Boolean);let index=-1;
 for(let i=0;i<p.length-1;i++)if(uuid.test(p[i])||/^\d{8}T\d{6}/.test(p[i]))index=i;
 if(index>=0){
  const kind=p.slice(0,index).reverse().find(x=>!uuid.test(x)&&!digest.test(x))??"Group";
  if(/^(scopes?|tenants?|projects?)$/i.test(kind)&&p.length>index+2)return {prefix:p.slice(0,index+2).join("/")+"/",label:humanize(p[index+1]),id:p[index]};
  return {prefix:p.slice(0,index+1).join("/")+"/",label:humanize(kind),id:p[index]};
 }
 const dir=p.slice(0,-1).join("/");
 return {prefix:dir?dir+"/":"",label:dir?humanize(p.at(-2)!):"Bucket root"};
}
function rank(o:ActivityObject){
 if(o.size>256*1024||!o.key.toLowerCase().endsWith(".json"))return 0;
 const name=humanize(objectLabel(o.key)).toLowerCase();
 return /request|input|role profile|job profile|run summary/.test(name)?3:/manifest|profile|summary|metadata/.test(name)?2:0;
}
const recentFirst=(a:ActivityObject,b:ActivityObject)=>(b.modified??"").localeCompare(a.modified??"")||a.key.localeCompare(b.key);
export function summarizeActivity(objects:ActivityObject[],prefix:string){
 const groups=new Map<string,ActivityGroup>();const folders=new Map<string,ActivityGroup>();
 function add(map:Map<string,ActivityGroup>,identity:{prefix:string;label:string;id?:string},o:ActivityObject){
   let g=map.get(identity.prefix);
   if(!g){g={...identity,count:0,bytes:0,recent:[]};map.set(identity.prefix,g);}
   g.count++;g.bytes+=o.size;
   if(o.modified){if(!g.oldest||o.modified<g.oldest)g.oldest=o.modified;if(!g.newest||o.modified>g.newest)g.newest=o.modified;}
   if(rank(o)>0&&(!g.sample||rank(o)>rank(g.sample)||rank(o)===rank(g.sample)&&recentFirst(o,g.sample)<0))g.sample=o;
   g.recent.push(o);
 }
 for(const o of objects){
  add(groups,groupKey(o.key),o);
  const rest=o.key.slice(prefix.length),i=rest.indexOf("/");
  if(i>=0){const name=rest.slice(0,i);add(folders,{prefix:prefix+name+"/",label:humanize(name)},o);}
 }
 const sort=(a:ActivityGroup,b:ActivityGroup)=>(b.newest??"").localeCompare(a.newest??"")||a.prefix.localeCompare(b.prefix);
 const result=[...groups.values()].sort(sort).map(g=>({...g,recent:g.recent.sort(recentFirst).slice(0,20)}));
 return {count:objects.length,bytes:objects.reduce((n,o)=>n+o.size,0),groupCount:result.length,groups:result.slice(0,100),folders:[...folders.values()].map(({recent,sample,...g})=>g),recent:[...objects].sort(recentFirst).slice(0,100)};
}
export type Activity=ReturnType<typeof summarizeActivity>&{partial:boolean;scannedAt:string};

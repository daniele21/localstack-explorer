export type OrgUnit={id:number;name:string;parent_id?:number|null;is_core_business?:boolean};
export type OrgJob={id:number;name:string;confirmed_at?:string|null};
export type OrgAssociation={unitId:number;jobId:number;unit:string;job:string};
export type Coverage={units:boolean;jobs:boolean;associations:boolean};
export type OrganizationData={units:OrgUnit[];jobs:OrgJob[];associations:OrgAssociation[];complete:Coverage};
export const emptyOrganization=():OrganizationData=>({units:[],jobs:[],associations:[],complete:{units:false,jobs:false,associations:false}});
export function organizationIndex(data:OrganizationData){
 const units=new Map(data.units.map(u=>[u.id,u])),jobs=new Map(data.jobs.map(j=>[j.id,j]));
 const rolesByUnit=new Map<number,Set<number>>(),unitsByRole=new Map<number,Set<number>>();
 const pairs=new Map<string,OrgAssociation>(),unitNames=new Map<number,string>(),jobNames=new Map<number,string>();
 for(const a of data.associations){
  pairs.set(a.unitId+":"+a.jobId,a);unitNames.set(a.unitId,a.unit);jobNames.set(a.jobId,a.job);
  if(!rolesByUnit.has(a.unitId))rolesByUnit.set(a.unitId,new Set());
  if(!unitsByRole.has(a.jobId))unitsByRole.set(a.jobId,new Set());
  rolesByUnit.get(a.unitId)!.add(a.jobId);unitsByRole.get(a.jobId)!.add(a.unitId);
 }
 // Linear traversal: separate actual roots, missing parents and cycles; never fabricate hierarchy.
 const issues=new Map<number,"missing-parent"|"cycle">(),done=new Set<number>();
 for(const u of units.values()){
  if(done.has(u.id))continue;
  const path:number[]=[],positions=new Map<number,number>();let cur:OrgUnit|undefined=u;
  while(cur&&!done.has(cur.id)){
   const seen=positions.get(cur.id);
   if(seen!==undefined){for(const id of path.slice(seen))issues.set(id,"cycle");break;}
   positions.set(cur.id,path.length);path.push(cur.id);
   if(cur.parent_id==null)break;
   const parent:OrgUnit|undefined=units.get(cur.parent_id);
   if(!parent){issues.set(cur.id,"missing-parent");break;}
   cur=parent;
  }
  path.forEach(id=>done.add(id));
 }
 const roots:number[]=[],unresolved:number[]=[],children=new Map<number,number[]>();
 for(const u of units.values()){
  if(issues.has(u.id)){unresolved.push(u.id);continue;}
  if(u.parent_id==null){roots.push(u.id);continue;}
  const list=children.get(u.parent_id)??[];list.push(u.id);children.set(u.parent_id,list);
 }
 const sort=(ids:number[])=>ids.sort((a,b)=>units.get(a)!.name.localeCompare(units.get(b)!.name)||a-b);
 sort(roots);sort(unresolved);children.forEach(sort);
 const count=(id:number,kind:"unit"|"job")=>(kind==="unit"?rolesByUnit:unitsByRole).get(id)?.size??0;
 const name=(id:number,kind:"unit"|"job")=>(kind==="unit"?units:jobs).get(id)?.name??(kind==="unit"?unitNames:jobNames).get(id)??"#"+id;
 const breadcrumb=(id:number)=>{const path:OrgUnit[]=[],seen=new Set<number>();let u=units.get(id);while(u&&!seen.has(u.id)){path.push(u);seen.add(u.id);u=u.parent_id==null?undefined:units.get(u.parent_id);}return path.reverse();};
 const visible=(expanded:Set<number>,includeUnresolved=false)=>{const out:{id:number;depth:number}[]=[],seen=new Set<number>(),stack=[...(includeUnresolved?unresolved:roots)].reverse().map(id=>({id,depth:0}));while(stack.length){const item=stack.pop()!;if(seen.has(item.id))continue;seen.add(item.id);out.push(item);if(expanded.has(item.id))for(const id of [...(children.get(item.id)??[])].reverse())stack.push({id,depth:item.depth+1});}return out;};
 return {units,jobs,pairs:[...pairs.values()],rolesByUnit,unitsByRole,roots,unresolved,children,issues,count,name,breadcrumb,visible};
}
export function relationCount(count:number,complete:boolean){return complete?String(count):count>0?count+"+": "—";}

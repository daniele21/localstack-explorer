import {test} from "node:test";
import assert from "node:assert/strict";
import {parseProfile,readProfiles,createDatabaseBrowser,verifiedManagedProfile} from "../src/server/database";
import {skillCatalogSQL,skillPageSQL,skillDetailSQL,findSkillTable,skillPreviewColumns,type SkillTable} from "../src/server/skill-engine";

const profile={id:"skill-engine-local",label:"Skill Engine",kind:"skill-engine",url:"postgresql://reader:fixture@127.0.0.1:5433/talentware_skill_engine_local?sslmode=disable"};
const table:SkillTable={schema:"skill_engine_execution",name:"generation_run",columns:[{name:"id",type:"uuid"},{name:"status",type:"text"},{name:"payload",type:"jsonb"},{name:"created_at",type:"timestamp with time zone"}],primaryKey:["id"]};
test("local Skill Engine profile handshake matches the launcher and exposes no secrets",()=>{
 const profiles=readProfiles({EXPLORER_DATABASES_JSON:JSON.stringify([profile,{id:"tenant",label:"Tenant",url:"postgresql://reader@localhost/tenant"}])});
 assert.deepEqual(createDatabaseBrowser(profiles).profiles(),[
  {id:profile.id,label:profile.label,kind:profile.kind,port:5433,database:"talentware_skill_engine_local",sslmode:"disable"},
  {id:"tenant",label:"Tenant",port:5432,database:"tenant",sslmode:"prefer"}
 ]);
 for(const bad of [{...profile,id:"another"},{...profile,url:profile.url.replace("127.0.0.1","remote.example")},{...profile,url:profile.url.replace("talentware_skill_engine_local","other")},{...profile,url:profile.url.replace("disable","require")},{...profile,kind:"unknown"}])assert.throws(()=>parseProfile(bad));
 assert.throws(()=>verifiedManagedProfile(profile,"example.rds.amazonaws.com"));
});
test("generic reads cannot be routed to managed or ordinary tenant profiles",async()=>{
 const p=parseProfile(profile);
 const other=parseProfile({id:"tenant",label:"Tenant",url:"postgresql://reader@localhost/tenant"});
 for(const db of [createDatabaseBrowser([other],"/not-a-binary"),createDatabaseBrowser([p],"/not-a-binary",true)]){
  await assert.rejects(db.skillCatalog(db.profiles()[0].id),/Explicit local Skill Engine profile required/);
  await assert.rejects(db.skillPage(db.profiles()[0].id,"public","job_title","0"),/Explicit local Skill Engine profile required/);
  await assert.rejects(db.skillDetail(db.profiles()[0].id,"public","job_title","0","0","a".repeat(32)),/Explicit local Skill Engine profile required/);
 }
});
test("catalog excludes system and unsafe relations; validated identifiers and bounded pages",()=>{
 assert.match(skillCatalogSQL,/has_table_privilege/);
 assert.match(skillCatalogSQL,/c.relkind IN \('r','p'\)/);
 assert.match(skillCatalogSQL,/information_schema/);
 assert.equal(findSkillTable([table],table.schema,table.name),table);
 assert.throws(()=>findSkillTable([table],"pg_catalog","pg_authid"));
 assert.throws(()=>findSkillTable([table],table.schema,'run"; DROP TABLE x;--'));
 assert.deepEqual(skillPreviewColumns(table),["id","status","created_at"]);
 assert.match(skillPageSQL(table,"2"),/ORDER BY t."created_at" DESC NULLS LAST,t."id" LIMIT 21 OFFSET 40/);
 assert.match(skillPageSQL({...table,primaryKey:[]},"0"),/t.tableoid,t.ctid/);
 for(const bad of ["-1","1;DROP TABLE x","10001","1.5"])assert.throws(()=>skillPageSQL(table,bad));
 assert.throws(()=>skillPageSQL({...table,name:'x";DELETE FROM y;--'},"0"));
 assert.throws(()=>skillPageSQL({...table,primaryKey:["x;--"]},"0"));
 assert.match(skillDetailSQL(table,"2","3","a".repeat(32)),/LIMIT 1 OFFSET 43/);
 assert.throws(()=>skillDetailSQL(table,"0","20","a".repeat(32)));
 assert.throws(()=>skillDetailSQL(table,"0","0","'; DROP TABLE x"));
});

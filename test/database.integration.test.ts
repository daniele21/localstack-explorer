import {test} from "node:test";
import assert from "node:assert/strict";
import {createDatabaseBrowser,readProfiles} from "../src/server/database";
test("separate tenant databases, exact relationships and read-only transactions",{skip:process.env.EXPLORER_DB_INTEGRATION!=="1",timeout:60000},async()=>{
 const profiles=readProfiles();
 const db=createDatabaseBrowser(profiles);
 assert.equal(db.profiles().length,2);
 const a=await db.overview("demo-a"),b=await db.overview("demo-b");
 assert.equal(a.readOnly,true);assert.equal(b.readOnly,true);
 assert.equal(a.database,"explorer_a");assert.equal(b.database,"explorer_b");
 assert.equal(a.jobTitles,1);assert.equal(b.jobTitles,1);assert.equal(a.units,2);
 const jobs=await db.records("demo-a","job-titles","", "0");
 assert.equal(jobs.total,1);assert.equal(jobs.rows[0].name,"Data Scientist");assert.equal(jobs.rows[0].related_count,1);
 const other=await db.records("demo-b","job-titles","","0");
 assert.equal(other.rows[0].name,"Software Engineer");
 assert.equal((await db.records("demo-b","job-titles","Data Scientist","0")).total,0);
 assert.equal((await db.records("demo-a","job-titles","' OR true; --","0")).total,0);
 assert.equal((await db.records("demo-a","job-titles","","1")).rows.length,0);
 const d=await db.detail("demo-a","job-titles","1");
 assert.equal(d.record.name,"Data Scientist");assert.equal(d.related[0].name,"Data & AI");
 const u=await db.detail("demo-a","units","2");
 assert.equal(u.record.parent_name,"Engineering");assert.equal(u.related[0].name,"Data Scientist");
 assert.equal((await db.detail("demo-a","units","1")).children[0].name,"Data & AI");
 assert.equal((await db.detail("demo-a","job-titles","2")).record,null);
});

test("disposable PostgreSQL role refuses writes even in a read-write transaction",{skip:process.env.EXPLORER_DB_INTEGRATION!=="1",timeout:60000},async()=>{
 const {execFile}=await import("node:child_process");
 const {promisify}=await import("node:util");
 const exec=promisify(execFile);
 // Fixed disposable CI fixture only, not a configurable remote endpoint.
 if(process.env.CI!=="true")return;
 const env={PATH:process.env.PATH,PGHOST:"127.0.0.1",PGPORT:"55432",PGDATABASE:"explorer_a",PGUSER:"explorer_reader",PGPASSWORD:"fixture-reader",PGSSLMODE:"disable",PGCONNECT_TIMEOUT:"3"};
 for(const statement of ["INSERT INTO public.job_title(id,name) VALUES (999,'forbidden')","UPDATE public.job_title SET name='forbidden' WHERE id=1","DELETE FROM public.job_title WHERE id=1","TRUNCATE public.job_title","CREATE TABLE public.forbidden(id int)","CREATE ROLE forbidden"]){
  await assert.rejects(exec("psql",["-X","-w","-v","ON_ERROR_STOP=1","-c","BEGIN READ WRITE; "+statement+"; ROLLBACK;"],{env,timeout:5000}),/permission denied|must be owner|must have createrole/i);
 }
 const result=await exec("psql",["-X","-w","-At","-c","SELECT name FROM public.job_title WHERE id=1"],{env,timeout:5000});
 assert.equal(result.stdout.trim(),"Data Scientist");
});

// Deliberately use the writer only on the synthetic CI database, never on a configurable tenant.
test("read-only transaction rejects persistent writes even for a privileged fixture identity",{skip:process.env.EXPLORER_DB_INTEGRATION!=="1"||process.env.CI!=="true",timeout:60000},async()=>{
 const {execFile}=await import("node:child_process");const {promisify}=await import("node:util");const exec=promisify(execFile);
 const env={PATH:process.env.PATH,PGHOST:"127.0.0.1",PGHOSTADDR:"127.0.0.1",PGPORT:"55432",PGDATABASE:"explorer_a",PGUSER:"postgres",PGPASSWORD:"fixture-admin",PGSSLMODE:"disable",PGCONNECT_TIMEOUT:"3",PGOPTIONS:"-c default_transaction_read_only=on -c statement_timeout=3000 -c lock_timeout=500"};
 const args=["-X","-w","-q","-At","-v","ON_ERROR_STOP=1","-c"];
 const baseline=await exec("psql",[...args,"BEGIN READ ONLY; SELECT name FROM public.job_title WHERE id=1; ROLLBACK;"],{env,timeout:5000});assert.equal(baseline.stdout.trim(),"Data Scientist");
 for(const sql of ["INSERT INTO public.job_title(id,name) VALUES (999,'forbidden')","UPDATE public.job_title SET name='forbidden' WHERE id=1","DELETE FROM public.job_title WHERE id=1","TRUNCATE public.job_title","CREATE TABLE public.forbidden(id int)","CREATE ROLE forbidden"]){
  await assert.rejects(exec("psql",[...args,"BEGIN READ ONLY; "+sql+"; ROLLBACK;"],{env,timeout:5000}),/read-only transaction/i);
 }
 const after=await exec("psql",[...args,"BEGIN READ ONLY; SELECT name FROM public.job_title WHERE id=1; ROLLBACK;"],{env,timeout:5000});assert.equal(after.stdout.trim(),baseline.stdout.trim());
});

test("organization index reads real disposable fixture and reuses association export cache",{skip:process.env.EXPLORER_DB_INTEGRATION!=="1",timeout:60000},async()=>{
 const db=createDatabaseBrowser(readProfiles(),undefined,true);
 try{
  const units=await db.organizationPage("demo-a","units");
  const jobs=await db.organizationPage("demo-a","job-titles");
  const links=await db.organizationPage("demo-a","associations");
  assert.equal(units.hasMore,false);assert.equal(units.rows.length,2);assert.equal(units.rows[1].parent_id,1);
  assert.equal(jobs.rows.length,1);assert.equal(jobs.rows[0].name,"Data Scientist");
  assert.deepEqual(links.rows,[{unitId:2,jobId:1,unit:"Data & AI",job:"Data Scientist"}]);
  const before=db.usage().queries;
  const result=await db.exportAllAssociations("demo-a",new AbortController().signal);
  assert.equal(result.count,1);assert.equal(db.usage().queries,before);
  assert.equal((await db.organizationPage("demo-b","job-titles")).rows[0].name,"Software Engineer");
 }finally{await db.shutdown();}
});

test("Skill Engine real PostgreSQL catalog, newest runs, JSON details and tenant isolation",{skip:process.env.EXPLORER_DB_INTEGRATION!=="1",timeout:60000},async()=>{
 const {parseProfile}=await import("../src/server/database");
 const profile=parseProfile({id:"skill-engine-local",kind:"skill-engine",label:"Skill Engine fixture",url:"postgresql://explorer_reader:fixture-reader@127.0.0.1:55432/talentware_skill_engine_local?sslmode=disable"});
 const db=createDatabaseBrowser([...readProfiles(),profile]);
 const id=profile.id,schema="skill_engine_execution",table="generation_run";
 const catalog=await db.skillCatalog(id);
 assert.equal(catalog.readOnly,true);
 assert.equal(catalog.database,"talentware_skill_engine_local");
 assert.deepEqual(catalog.tables.map(t=>t.name),["generation_run","no_pk","artifact"]);
 assert.deepEqual(catalog.tables[0].primaryKey,["id"]);
 const first=await db.skillPage(id,schema,table,"0");
 assert.equal(first.rows.length,20);
 assert.equal(first.hasMore,true);
 assert.equal(first.rows[0].cells[first.columns.indexOf("status")],"PAUSED");
 const last=await db.skillPage(id,schema,table,"1");
 assert.equal(last.rows.length,5);
 assert.equal(last.hasMore,false);
 const detail=await db.skillDetail(id,schema,table,"0","0",first.rows[0].fingerprint);
 assert.equal(detail.truncated,false);
 assert.equal(JSON.parse(detail.text).payload.step,"W3b");
 assert.equal(JSON.parse(detail.text).parent_run_id,24);
 const artifacts=await db.skillPage(id,"skill_engine_storage","artifact","0");
 const large=await db.skillDetail(id,"skill_engine_storage","artifact","0","1",artifacts.rows[1].fingerprint);
 assert.equal(large.truncated,true);
 assert.equal(large.text.length,200000);
 assert.equal((await db.skillPage(id,schema,"no_pk","0")).rows.length,1);
 await assert.rejects(db.skillDetail(id,schema,table,"0","1",first.rows[0].fingerprint),/Record changed/);
 await assert.rejects(db.skillPage(id,"pg_catalog","pg_authid","0"),/not available/);
 await assert.rejects(db.skillPage(id,schema,"no_permission","0"),/not available/);
 await assert.rejects(db.skillCatalog("demo-a"),/Explicit local/);
});

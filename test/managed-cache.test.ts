import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createDatabaseBrowser,parseProfile} from "../src/server/database";
test("managed requests cache successful results and coalesce concurrent reads, isolated by session and profile",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"infralens-cache-"));
 const binary=join(dir,"fake-psql"),log=join(dir,"calls");
 writeFileSync(binary,"#!/usr/bin/env node\nconst fs=require('node:fs');fs.appendFileSync("+JSON.stringify(log)+",'x');setTimeout(()=>console.log(JSON.stringify({database:'fixture',readOnly:true,rows:[{id:1,name:'synthetic'}],record:{id:1},related:[]})),40);\n",{mode:0o700});
 const profiles=["a","b"].map(id=>parseProfile({id,label:id,url:"postgresql://reader@127.0.0.1/db?sslmode=require"}));
 const db=createDatabaseBrowser(profiles,binary,true);
 const calls=()=>readFileSync(log,"utf8").length;
 try{
  const [a,b]=await Promise.all([db.overview("a"),db.overview("a")]);
  assert.deepEqual(a,b);a.database="changed";
  assert.equal((await db.overview("a")).database,"fixture");assert.equal(calls(),1);
  await db.records("a","job-titles","","0");await db.records("a","job-titles","","00");
  assert.equal(calls(),2);
  await db.records("a","units","","0");await db.detail("a","units","1");await db.overview("b");
  assert.equal(calls(),5);
  const u=db.usage();assert.equal(u.queries,5);assert.equal(u.cacheHits,2);assert.equal(u.coalesced,1);assert.equal(u.cacheEntries,5);assert.ok(u.cacheBytes>0);
  await db.shutdown();assert.equal(db.usage().cacheEntries,0);assert.equal(db.usage().cacheBytes,0);
  assert.throws(()=>db.overview("a"),/Session closed/);
  const fresh=createDatabaseBrowser(profiles,binary,true);
  try{await fresh.overview("a");assert.equal(calls(),6);assert.equal(fresh.usage().cacheHits,0);}finally{await fresh.shutdown();}
 }finally{await db.shutdown();rmSync(dir,{recursive:true,force:true});}
});
test("failed requests are not cached",async()=>{
 const p=parseProfile({id:"a",label:"a",url:"postgresql://reader@127.0.0.1/db?sslmode=require"});
 const db=createDatabaseBrowser([p],"/nonexistent/psql",true);
 try{await assert.rejects(db.overview("a"));await assert.rejects(db.overview("a"));assert.equal(db.usage().queries,2);assert.equal(db.usage().cacheEntries,0);}finally{await db.shutdown();}
});

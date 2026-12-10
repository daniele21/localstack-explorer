import {test} from "node:test";
import assert from "node:assert/strict";
import {managedOverviewSQL,managedRecordsSQL,managedDetailSQL,createDatabaseBrowser,parseProfile} from "../src/server/database";
test("managed pages and relations are bounded and exact counts are absent",()=>{
 assert.ok(!/count\s*\(/i.test(managedOverviewSQL));
 for(const k of ["job-titles","units"] as const){
  assert.match(managedRecordsSQL(k,"","19"),/LIMIT 51 OFFSET 950/);
  assert.throws(()=>managedRecordsSQL(k,"","20"));
  assert.throws(()=>managedRecordsSQL(k,"search","0"));
  assert.throws(()=>managedDetailSQL(k,"1;DELETE"));
  const d=managedDetailSQL(k,"1");assert.ok(!/count\s*\(/i.test(d));assert.match(d,/LIMIT 51/);
 }
});
test("closed managed browser does not execute queries",async()=>{
 const p=parseProfile({id:"a",label:"A",url:"postgresql://reader@127.0.0.1/db?sslmode=require"});
 const db=createDatabaseBrowser([p],"/nonexistent/psql",true);
 await db.shutdown();assert.throws(()=>db.overview("a"),/Session closed/);
});

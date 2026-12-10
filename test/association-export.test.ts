import {test} from "node:test";
import assert from "node:assert/strict";
import {collectAssociations,associationsCSV} from "../src/server/association-export";
import {managedAssociationsSQL,createDatabaseBrowser,parseProfile} from "../src/server/database";
test("collect cached associations from both directions without duplicate IDs or lookahead",()=>{
 const a={unitId:2,jobId:4,unit:"Data, AI",job:'=SUM(1,2)'};
 const rows=collectAssociations([{operation:"associations-page",value:{rows:[a]}},{operation:"unit-detail",value:{record:{id:2,name:a.unit},related:[{id:4,name:a.job}]}},{operation:"job-title-detail",value:{record:{id:4,name:a.job},related:[{id:2,name:a.unit}]}},{operation:"units-page",value:{rows:[a]}}]);
 assert.deepEqual(rows,[a]);assert.equal(associationsCSV("Example",rows),'\uFEFFAzienda,Unita,JobTitle\r\n"Example","Data, AI","\'=SUM(1,2)"\r\n');
 assert.equal(collectAssociations([{operation:"associations-page",value:{rows:Array.from({length:51},(_,i)=>({...a,jobId:i}))}}]).length,50);
});
test("association reads bounded, export does not execute SQL",async()=>{
 assert.match(managedAssociationsSQL("19"),/LIMIT 51 OFFSET 950/);assert.throws(()=>managedAssociationsSQL("20"));
 const db=createDatabaseBrowser([parseProfile({id:"a",label:"A",url:"postgresql://reader@127.0.0.1/db?sslmode=require"})],"/nonexistent/psql",true);
 assert.equal(db.exportAssociations("a").count,0);assert.equal(db.usage().queries,0);
 await db.shutdown();assert.throws(()=>db.exportAssociations("a"));
});

test("full export keyset SQL is bounded and validates cursor",async()=>{
 const {fullAssociationsSQL}=await import("../src/server/database");
 assert.match(fullAssociationsSQL(),/LIMIT 501/);assert.doesNotMatch(fullAssociationsSQL(),/OFFSET|count\(/i);
 assert.match(fullAssociationsSQL({unitId:2,jobId:3}),/\(l.unit_id,l.job_title_id\) > \(2,3\)/);
 assert.throws(()=>fullAssociationsSQL({unitId:1,jobId:NaN}));
});
test("full export reads uncached associations across pages and reuses completed CSV",async()=>{
 const {mkdtempSync,writeFileSync,rmSync,readFileSync}=await import("node:fs");
 const {tmpdir}=await import("node:os");const {join}=await import("node:path");
 const dir=mkdtempSync(join(tmpdir(),"infralens-export-"));
 const binary=join(dir,"fake-psql"),log=join(dir,"calls");
 writeFileSync(binary,"#!/usr/bin/env node\nconst fs=require('node:fs');const sql=process.argv.at(-1);fs.appendFileSync("+JSON.stringify(log)+",'x');if(!sql.startsWith('BEGIN READ ONLY; SELECT '))process.exit(1);const after=sql.match(/> \\(1,(\\d+)\\)/);const start=after?Number(after[1])+1:1;console.log(JSON.stringify({rows:Array.from({length:Math.max(0,Math.min(501,725-start+1))},(_,i)=>({unitId:1,jobId:start+i,unit:'Unit',job:'Job '+(start+i)}))}));\n",{mode:0o700});
 const db=createDatabaseBrowser([parseProfile({id:"a",label:"A",url:"postgresql://reader@127.0.0.1/db?sslmode=require"})],binary,true);
 try{
  const c=new AbortController();
  assert.equal(db.exportAssociations("a").count,0);
  const a=await db.exportAllAssociations("a",c.signal);
  assert.equal(a.count,725);assert.equal(a.csv.split("\r\n").length,727);
  assert.equal(readFileSync(log,"utf8").length,2);
  assert.deepEqual(await db.exportAllAssociations("a",c.signal),a);
  assert.equal(readFileSync(log,"utf8").length,2);
  c.abort();await assert.rejects(db.exportAllAssociations("a",c.signal));
 }finally{await db.shutdown();rmSync(dir,{recursive:true,force:true});}
});
test("full export validates strict ordering and rejects malformed rows",async()=>{
 const {checkedExportPage}=await import("../src/server/association-export");
 const a={unitId:1,jobId:2,unit:"Unit",job:"Job"};
 assert.deepEqual(checkedExportPage({rows:[a]}),[a]);
 assert.throws(()=>checkedExportPage({rows:[a,a]}));
 assert.throws(()=>checkedExportPage({rows:[a]},a));
 assert.throws(()=>checkedExportPage({rows:[{...a,jobId:"invalid"}]}));
});

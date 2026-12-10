import {test} from "node:test";
import assert from "node:assert/strict";
import {collectAssociations,associationsCSV} from "../src/server/association-export";
import {managedAssociationsSQL,createDatabaseBrowser,parseProfile} from "../src/server/database";
test("collect cached associations from both directions without duplicate IDs or lookahead",()=>{
 const a={unitId:2,jobId:4,unit:"Data, AI",job:'=SUM(1,2)'};
 const rows=collectAssociations([{operation:"associations-page",value:{rows:[a]}},{operation:"unit-detail",value:{record:{id:2,name:a.unit},related:[{id:4,name:a.job}]}},{operation:"job-title-detail",value:{record:{id:4,name:a.job},related:[{id:2,name:a.unit}]}},{operation:"units-page",value:{rows:[a]}}]);
 assert.deepEqual(rows,[a]);assert.equal(associationsCSV("Example",rows),'\uFEFFNomeAzienda,Unita,JobTitle\r\n"Example","Data, AI","\'=SUM(1,2)"\r\n');
 assert.equal(collectAssociations([{operation:"associations-page",value:{rows:Array.from({length:51},(_,i)=>({...a,jobId:i}))}}]).length,50);
});
test("association reads bounded, export does not execute SQL",async()=>{
 assert.match(managedAssociationsSQL("19"),/LIMIT 51 OFFSET 950/);assert.throws(()=>managedAssociationsSQL("20"));
 const db=createDatabaseBrowser([parseProfile({id:"a",label:"A",url:"postgresql://reader@127.0.0.1/db?sslmode=require"})],"/nonexistent/psql",true);
 assert.equal(db.exportAssociations("a").count,0);assert.equal(db.usage().queries,0);
 await db.shutdown();assert.throws(()=>db.exportAssociations("a"));
});

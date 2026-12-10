import {test} from "node:test";
import assert from "node:assert/strict";
import {parseProfile,readProfiles,recordsSQL,detailSQL,dataset,createDatabaseBrowser} from "../src/server/database";
test("loopback database profiles and no leaked credentials",()=>{
 const p=parseProfile({id:"demo",label:"Demo",url:"postgresql://reader:password@localhost:15432/postgres?sslmode=require"});
 assert.equal(p.port,15432);assert.equal(p.sslmode,"require");
 assert.deepEqual(createDatabaseBrowser([p]).profiles(),[{id:"demo",label:"Demo",port:15432,database:"postgres",sslmode:"require"}]);
 for(const url of ["postgresql://reader@prod.example.com/postgres","postgresql://reader@127.0.0.1/postgres?host=remote","postgresql://reader@127.0.0.1/x%3Dhost","postgresql://reader@127.0.0.1/postgres?sslmode=verify-full"])assert.throws(()=>parseProfile({id:"x",label:"x",url}));
 assert.throws(()=>readProfiles({EXPLORER_DATABASES_JSON:'[{"id":"x","label":"x","url":"postgresql://x@127.0.0.1/db"},{"id":"x","label":"x","url":"postgresql://x@127.0.0.1/db"}]'}));
});
test("fixed read queries reject injection and paginate",()=>{
 const s=recordsSQL("job-titles","'; DROP TABLE job_title; --","2");
 assert.ok(!s.includes("DROP TABLE"));assert.ok(s.includes("LIMIT 50 OFFSET 100"));
 assert.throws(()=>recordsSQL("units","","0;DELETE"));
 assert.throws(()=>detailSQL("units","1;DELETE"));
 assert.throws(()=>dataset("employee"));
});

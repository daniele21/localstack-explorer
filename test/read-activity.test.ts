import {test} from "node:test";
import assert from "node:assert/strict";
import {createReadActivity,countResultRows} from "../src/server/read-activity";
import {createTenantProvider} from "../src/server/tenant-provider";
import {createDatabaseBrowser,parseProfile} from "../src/server/database";
test("activity snapshots are bounded, isolated, and contain no returned values",()=>{
 const a=createReadActivity();
 for(let i=0;i<35;i++){a.start();a.finish("job-titles-page","completed",2,3,7);}
 a.finish("units-page","blocked");
 const x=a.snapshot();
 assert.equal(x.events.length,30);assert.equal(x.started,35);assert.equal(x.rows,105);assert.equal(x.bytes,245);assert.equal(x.blocked,1);
 x.events[0]!.rows=999;assert.notEqual(a.snapshot().events[0]!.rows,999);
 assert.equal(countResultRows({rows:[{name:"private"}],related:[{}],record:{},children:[{},{}]}),5);
 assert.equal(createReadActivity().snapshot().events.length,0);
});
test("activity snapshot never starts a query or calls a provider",async()=>{
 const p=createTenantProvider("/nonexistent/provider","/nonexistent/psql");
 assert.deepEqual(p.activity("a","bad"),{active:false});
 const db=createDatabaseBrowser([parseProfile({id:"a",label:"A",url:"postgresql://reader@127.0.0.1/db?sslmode=require"})],"/nonexistent/psql",true);
 const before=db.usage();for(let i=0;i<100;i++)assert.deepEqual(db.usage(),before);
 await assert.rejects(db.overview("a"));
 const after=db.usage();assert.equal(after.started,1);assert.equal(after.failed,1);assert.equal(after.bytes,0);
 await db.shutdown();
});

import {test} from "node:test";import assert from "node:assert/strict";
import {parseCatalog,createTenantProvider} from "../src/server/tenant-provider";
test("catalog validates identifiers, drops private metadata and sorts",()=>{
 assert.deepEqual(parseCatalog([{id:"b",label:"Beta",available:false,reason:"Missing profile",secret:"hidden"},{id:"a",label:"Alpha",available:true}]),[{id:"a",label:"Alpha",available:true},{id:"b",label:"Beta",available:false,reason:"Missing profile"}]);
 for(const x of [[{id:"../bad",label:"Bad",available:true}],[{id:"a",label:"A",available:true},{id:"a",label:"A",available:true}]])assert.throws(()=>parseCatalog(x));
});
test("disabled provider cannot open arbitrary connections",async()=>{
 const p=createTenantProvider("/nonexistent/provider");
 await assert.rejects(p.connect("a"));
 assert.throws(()=>p.browser("a","fake"));
});

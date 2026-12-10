import {test} from "node:test";import assert from "node:assert/strict";
import {parseCatalog,createTenantProvider,parseProviderTiming} from "../src/server/tenant-provider";
test("catalog validates identifiers, drops private metadata and sorts",()=>{
 assert.deepEqual(parseCatalog([{id:"b",label:"Beta",available:false,reason:"Missing profile",secret:"hidden"},{id:"a",label:"Alpha",available:true}]),[{id:"a",label:"Alpha",available:true},{id:"b",label:"Beta",available:false,reason:"Missing profile"}]);
 for(const x of [[{id:"../bad",label:"Bad",available:true}],[{id:"a",label:"A",available:true},{id:"a",label:"A",available:true}]])assert.throws(()=>parseCatalog(x));
});
test("disabled provider cannot open arbitrary connections",async()=>{
 const p=createTenantProvider("/nonexistent/provider");
 await assert.rejects(p.connect("a"));
 assert.throws(()=>p.browser("a","fake"));
});

test("catalog retains explicit authentication mode and rejects unknown modes",()=>{
 assert.equal(parseCatalog([{id:"a",label:"A",available:true,authMode:"application-readonly"}])[0]?.authMode,"application-readonly");
 assert.throws(()=>parseCatalog([{id:"a",label:"A",available:true,authMode:"unknown"}]));
});
test("application mode needs acknowledgment before provider connect",async()=>{
 const {mkdtempSync,writeFileSync,rmSync}=await import("node:fs");
 const {tmpdir}=await import("node:os");const {join}=await import("node:path");
 const dir=mkdtempSync(join(tmpdir(),"infralens-policy-"));
 try{const script=join(dir,"provider");writeFileSync(script,'#!/bin/sh\\nif [ "$1" = list ]; then echo \'[{"id":"a","label":"A","available":true,"authMode":"application-readonly"}]\'; else exit 99; fi\\n'.replaceAll("\\n","\n"),{mode:0o700});
 const p=createTenantProvider(script);await assert.rejects(p.connect("a"),/acknowledgment/);await p.shutdown();
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("provider timings expose only bounded numeric fields",()=>{
 assert.deepEqual(parseProviderTiming({discoveryMs:12.4,identityMs:-1,transportMs:900,credentialMs:"secret",preflightMs:Infinity,providerTotalMs:180001,password:"hidden"}),{discoveryMs:12,transportMs:900});
 assert.deepEqual(parseProviderTiming(null),{});
});

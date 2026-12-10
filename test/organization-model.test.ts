import test from "node:test";import assert from "node:assert/strict";
import {organizationIndex,emptyOrganization,relationCount} from "../src/web/organization-model";
import {organizationPageSQL,fullAssociationsSQL} from "../src/server/database";
test("index deduplicates by ID, preserves parent hierarchy and both relation directions",()=>{
 const d=emptyOrganization();d.units=[{id:1,name:"Root"},{id:2,name:"Same",parent_id:1},{id:3,name:"Same",parent_id:1},{id:4,name:"Missing",parent_id:99},{id:5,name:"Cycle",parent_id:6},{id:6,name:"Cycle",parent_id:5}];d.jobs=[{id:1,name:"Role"},{id:2,name:"Role"}];
 d.associations=[{unitId:2,jobId:1,unit:"Same",job:"Role"},{unitId:3,jobId:1,unit:"Same",job:"Role"},{unitId:2,jobId:1,unit:"Same",job:"Role"}];
 const i=organizationIndex(d);assert.equal(i.count(1,"job"),2);assert.equal(i.count(2,"unit"),1);assert.equal(i.count(2,"job"),0);assert.equal(i.pairs.length,2);assert.deepEqual(i.roots,[1]);assert.deepEqual(i.breadcrumb(2).map(x=>x.id),[1,2]);assert.equal(i.issues.get(4),"missing-parent");assert.equal(i.issues.get(5),"cycle");assert.equal(i.issues.get(6),"cycle");assert.equal(i.visible(new Set([1])).length,3);assert.equal(relationCount(0,false),"—");assert.equal(relationCount(2,false),"2+");
});
test("large deep hierarchy is iterative and bounded by loaded data",()=>{
 const d=emptyOrganization();d.units=Array.from({length:5000},(_,i)=>({id:i+1,name:"Unit "+i,parent_id:i===0?null:i}));
 const index=organizationIndex(d);assert.equal(index.visible(new Set(d.units.map(u=>u.id))).length,5000);assert.equal(index.breadcrumb(5000).length,5000);
});
test("organization SQL is bounded, no counts, validated cursor and reuses export",()=>{
 assert.match(organizationPageSQL("units","5"),/u.id > 5.*LIMIT 501/);assert.doesNotMatch(organizationPageSQL("job-titles"),/count\(|customer_id|OFFSET/i);assert.equal(organizationPageSQL("associations","2","3"),fullAssociationsSQL({unitId:2,jobId:3}));assert.throws(()=>organizationPageSQL("units","1;DROP"));assert.throws(()=>organizationPageSQL("associations","1"));assert.throws(()=>organizationPageSQL("employees"));
});

import {test} from "node:test";import assert from "node:assert/strict";import {summarizeActivity,objectLabel} from "../src/shared/activity";
test("activity aggregates descendants and groups paths without inventing timestamps",()=>{
 const id="11111111-2222-4333-8444-555555555555",hash="a".repeat(64),root="scopes/"+id+"/runs/"+id+"/";
 const objects=[{key:root+"request.json/"+hash+".json",size:12,modified:"2026-01-01T10:00:00Z"},{key:root+"output.json/"+hash+".json",size:20,modified:"2026-01-02T10:00:00Z"}];
 const r=summarizeActivity(objects,"");
 assert.equal(r.count,2);assert.equal(r.groups[0].prefix,root);assert.equal(r.groups[0].newest,objects[1].modified);assert.equal(r.groups[0].oldest,objects[0].modified);assert.equal(r.folders[0].bytes,32);assert.equal(r.groups[0].sample?.key,objects[0].key);assert.equal(objectLabel(objects[1].key),"Output");
});

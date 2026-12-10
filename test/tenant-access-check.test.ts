import {test} from "node:test";
import assert from "node:assert/strict";
import {parseAccessReport} from "../src/server/tenant-provider";
test("qualification report is fail-closed and strips arbitrary provider messages",()=>{
 const value={id:"a",mode:"platform",checkedAt:1,connectAllowed:false,checks:["profile","identity","rds","reader","ca","transport","iam","postgres","approval"].map(id=>({id,status:"unknown",message:"secret-value"}))};
 assert.ok(!JSON.stringify(parseAccessReport(value,"a")).includes("secret-value"));
 assert.throws(()=>parseAccessReport({...value,connectAllowed:true},"a"));
 assert.throws(()=>parseAccessReport(value,"b"));
});

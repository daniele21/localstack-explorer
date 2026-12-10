import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {verifiedManagedProfile} from "../src/server/database";
test("managed identity requires loopback URL, RDS hostname and local CA",()=>{
 const dir=mkdtempSync(join(tmpdir(),"infralens-ca-"));
 try{
  const ca=join(dir,"ca.pem");writeFileSync(ca,"fixture");
  const input={id:"a",label:"A",url:"postgresql://reader:fixture@127.0.0.1:15433/postgres?sslmode=require"};
  const p=verifiedManagedProfile(input,"demo.example.eu-central-1.rds.amazonaws.com",ca);
  assert.equal(p.sslmode,"verify-full");assert.equal(p.tlsHost,"demo.example.eu-central-1.rds.amazonaws.com");assert.equal(p.tlsCA,ca);
  for(const host of [undefined,"localhost","evil.rds.amazonaws.com.example.com","a,b.rds.amazonaws.com","127.0.0.1"])assert.throws(()=>verifiedManagedProfile(input,host,ca));
  assert.throws(()=>verifiedManagedProfile(input,p.tlsHost,join(dir,"missing")));
  assert.throws(()=>verifiedManagedProfile({...input,url:input.url.replace("127.0.0.1","remote.example.com")},p.tlsHost,ca));
 }finally{rmSync(dir,{recursive:true,force:true});}
});

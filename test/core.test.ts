import { test } from "node:test";
import assert from "node:assert/strict";
import { localEndpoint, readConfig, isAllowedHost } from "../src/server/config";
import { normalizeMessages } from "../src/server/clients";
import { apiUrl, pretty } from "../src/web/api";
test("only explicit HTTP loopback endpoint",()=>{
  assert.equal(localEndpoint("http://127.0.0.1:4566"),"http://127.0.0.1:4566");
  for(const url of ["https://s3.amazonaws.com","http://192.168.1.2:4566","http://127.0.0.1:4566/path","http://user@127.0.0.1:4566","http://127.0.0.1:4566?x=y"]) assert.throws(()=>localEndpoint(url));
  assert.equal(readConfig({}).credentials.accessKeyId,"test");
  assert.throws(()=>readConfig({EXPLORER_PORT:"abc"}));
  assert.equal(isAllowedHost("evil.test:8787",8787),false);
  assert.equal(isAllowedHost("127.0.0.1:8787",8787),true);
});
test("developer SQS endpoint response variants",()=>{
  const message={MessageId:"1",Body:"{}"};
  assert.deepEqual(normalizeMessages([message]),[message]);
  assert.deepEqual(normalizeMessages({Messages:[message]}),[message]);
  assert.deepEqual(normalizeMessages({ReceiveMessageResponse:{ReceiveMessageResult:{Message:[message]}}}),[message]);
  assert.deepEqual(normalizeMessages({ReceiveMessageResponse:{ReceiveMessageResult:{}}}),[]);
  assert.throws(()=>normalizeMessages({error:"unsupported"}));
});
test("object keys encoded and JSON formatted",()=>{
  assert.equal(apiUrl("s3/preview",{key:"a/b + &.json"}),"/api/s3/preview?key=a%2Fb+%2B+%26.json");
  assert.equal(pretty('{"a":1}'),'{\n  "a": 1\n}');
  assert.equal(pretty("text"),"text");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { S3Client, CreateBucketCommand, PutObjectCommand, DeleteObjectCommand, DeleteBucketCommand } from "@aws-sdk/client-s3";
import { SQSClient, CreateQueueCommand, SendMessageCommand, GetQueueAttributesCommand, DeleteQueueCommand } from "@aws-sdk/client-sqs";
import { createApp } from "../src/server/app";
import { readConfig } from "../src/server/config";

test("isolated LocalStack 4.10: browse S3 and inspect SQS without consuming", { skip: process.env.EXPLORER_INTEGRATION !== "1", timeout: 60000 }, async () => {
  // Opt-in only. Creates and removes uniquely named fixtures in a disposable emulator.
  const config = readConfig();
  const base = { endpoint: config.endpoint, region: config.region, credentials: config.credentials, maxAttempts: 1 };
  const s3 = new S3Client({ ...base, forcePathStyle: true });
  const sqs = new SQSClient({ ...base, useQueueUrlAsEndpoint: false });
  const otherRegion=config.region==="eu-central-1"?"us-east-1":"eu-central-1";
  const otherSqs=new SQSClient({...base,region:otherRegion,useQueueUrlAsEndpoint:false});
  const name = "explorer-it-" + randomUUID();
  const key = "runs/example.json";
  const body = '{"hello":"LocalStack"}';
  let bucketCreated = false;
  let queueUrl: string | undefined;
  let otherQueueUrl:string|undefined;
  const server = createServer();
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    server.on("request", createApp({ ...config, port: addr.port }));
    const root = "http://127.0.0.1:" + addr.port;
    const get = async (path: string) => {
      const r = await fetch(root + "/api/" + path);
      assert.equal(r.status, 200, await r.clone().text());
      return r.json();
    };
    await s3.send(new CreateBucketCommand({ Bucket: name }));
    bucketCreated = true;
    await s3.send(new PutObjectCommand({ Bucket: name, Key: key, Body: body, ContentType: "application/json" }));
    const q = await sqs.send(new CreateQueueCommand({ QueueName: name }));
    queueUrl = q.QueueUrl;
    assert.ok(queueUrl);
    await sqs.send(new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: body }));
    assert.equal((await get("health")).health.version.split(".").slice(0,2).join("."), "4.10");
    assert.ok((await get("s3/buckets")).some((b: any) => b.name === name));
    const query = "bucket=" + name;
    assert.ok((await get("s3/objects?" + query)).folders.includes("runs/"));
    assert.equal((await get("s3/objects?" + query + "&prefix=runs%2F")).objects[0].key, key);
    const scan = await get("s3/scan?" + query + "&search=EXAMPLE");
    assert.equal(scan.count, 1);
    assert.equal(scan.bytes, Buffer.byteLength(body));
    assert.equal(scan.matches[0].key, key);
    assert.deepEqual((await get("s3/scan?" + query + "&prefix=missing%2F")).matches, []);
    const objectQuery = query + "&key=" + encodeURIComponent(key);
    assert.equal((await get("s3/preview?" + objectQuery)).text, body);
    const download = await fetch(root + "/api/s3/download?" + objectQuery);
    assert.equal(download.status, 200);
    assert.equal(await download.text(), body);
    assert.match(download.headers.get("content-disposition") ?? "", /^attachment/);
    const queues = await get("sqs/queues");
    assert.ok(queues.queues.some((x: any) => x.name === name&&x.region===config.region));
    const other=await otherSqs.send(new CreateQueueCommand({QueueName:name}));
    otherQueueUrl=other.QueueUrl;
    assert.ok(otherQueueUrl);
    await otherSqs.send(new SendMessageCommand({QueueUrl:otherQueueUrl,MessageBody:'{"region":"other"}'}));
    const discovered=await get("sqs/queues");
    assert.ok(discovered.queues.some((x:any)=>x.name===name&&x.region===otherRegion));
    const otherPeek=await get("sqs/messages?name="+name+"&region="+otherRegion);
    assert.equal(otherPeek.messages[0].Body,'{"region":"other"}');
    assert.equal((await get("sqs/queue?name="+name+"&region="+otherRegion)).region,otherRegion);
    const activity=await get("s3/activity?"+query);
    assert.equal(activity.count,1);
    assert.equal(activity.partial,false);
    assert.equal(activity.groups[0].prefix,"runs/");
    assert.ok(activity.folders[0].newest);
    assert.equal(activity.recent[0].key,key);
    for (let i=0; i<2; i++) {
      const peek = await get("sqs/messages?name=" + name);
      assert.equal(peek.total, 1);
      assert.equal(peek.messages[0].Body, body);
      const attrs = peek.messages[0].Attribute ?? peek.messages[0].Attributes;
      const receiveCount = Array.isArray(attrs) ? attrs.find((x: any) => x.Name === "ApproximateReceiveCount")?.Value : attrs?.ApproximateReceiveCount;
      assert.equal(String(receiveCount), "0");
    }
    const attrs = await sqs.send(new GetQueueAttributesCommand({ QueueUrl: queueUrl, AttributeNames: ["ApproximateNumberOfMessages","ApproximateNumberOfMessagesNotVisible"] }));
    assert.equal(attrs.Attributes?.ApproximateNumberOfMessages, "1");
    assert.equal(attrs.Attributes?.ApproximateNumberOfMessagesNotVisible, "0");
    assert.equal((await fetch(root + "/api/sqs/queues", { method:"POST" })).status,405);
    assert.equal((await fetch(root + "/api/health",{ headers:{ Origin:"https://example.com" } })).status,403);
  } finally {
    server.close();
    if(otherQueueUrl)await otherSqs.send(new DeleteQueueCommand({QueueUrl:otherQueueUrl}));
    if (queueUrl) await sqs.send(new DeleteQueueCommand({ QueueUrl: queueUrl }));
    if (bucketCreated) {
      await s3.send(new DeleteObjectCommand({ Bucket: name, Key: key }));
      await s3.send(new DeleteBucketCommand({ Bucket: name }));
    }
    s3.destroy(); sqs.destroy();otherSqs.destroy();
  }
});

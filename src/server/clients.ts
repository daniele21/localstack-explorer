import { S3Client, ListBucketsCommand, ListObjectsV2Command, HeadObjectCommand, GetObjectCommand, ListObjectVersionsCommand, GetBucketLocationCommand } from "@aws-sdk/client-s3";
import { SQSClient, ListQueuesCommand, GetQueueAttributesCommand, GetQueueUrlCommand } from "@aws-sdk/client-sqs";
import { Readable } from "node:stream";
import type { Config } from "./config";
import { summarizeActivity, type ActivityObject } from "../shared/activity";

export const PREVIEW_LIMIT = 256 * 1024;
export function normalizeMessages(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") throw new Error("Unexpected SQS developer endpoint response");
  const d = data as any;
  const result = d.ReceiveMessageResponse?.ReceiveMessageResult;
  const messages = d.Messages ?? result?.Message;
  if (Array.isArray(messages)) return messages;
  if (messages && typeof messages === "object") return [messages];
  if (result && messages == null) return [];
  throw new Error("Unexpected SQS developer endpoint response");
}
export function createClients(config: Config) {
  const { endpoint, region, credentials } = config;
  const base = { endpoint, region, credentials, maxAttempts: 1, requestHandler: { connectionTimeout: 2500, requestTimeout: 10000 } };
  const s3 = new S3Client({ ...base, forcePathStyle: true });
  const sqsClients=new Map<string,SQSClient>();
  function sqsFor(r=region){
    if(!/^[a-z0-9-]{1,40}$/.test(r))throw Error("Invalid emulated region");
    let client=sqsClients.get(r);
    if(!client){client=new SQSClient({...base,region:r,useQueueUrlAsEndpoint:false});sqsClients.set(r,client);}
    return client;
  }
  let discovery:{expires:number;promise:Promise<string[]>}|undefined;
  function discoverRegions(){
    if(discovery&&Date.now()<discovery.expires)return discovery.promise;
    const promise=(async()=>{
      const candidates=new Set([region,"us-east-1","eu-central-1","eu-west-1","us-west-2"]);
      try{
        const result=await s3.send(new ListBucketsCommand({}),signal());
        const buckets=(result.Buckets??[]).slice(0,20);
        for(let i=0;i<buckets.length;i+=5){
          const locations=await Promise.allSettled(buckets.slice(i,i+5).map(b=>s3.send(new GetBucketLocationCommand({Bucket:b.Name}),signal())));
          for(const result of locations)if(result.status==="fulfilled"){
            const location=result.value.LocationConstraint;
            candidates.add(location==="EU"?"eu-west-1":location||"us-east-1");
          }
        }
      }catch{/* SQS still works without S3. */}
      return [...candidates].slice(0,20);
    })();
    discovery={expires:Date.now()+60000,promise};return promise;
  }
  const signal = () => ({ abortSignal: AbortSignal.timeout(12000) });
  async function queueUrl(name: string, r=region) {
    if (!/^[a-zA-Z0-9_-]+(?:\.fifo)?$/.test(name)) throw new Error("Invalid queue name");
    const result = await sqsFor(r).send(new GetQueueUrlCommand({ QueueName: name }), signal());
    if (!result.QueueUrl) throw new Error("Queue not found");
    return result.QueueUrl;
  }
  async function localGet(path: string) {
    const response = await fetch(endpoint + path, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("LocalStack returned HTTP " + response.status);
    return response.json();
  }
  return {
    health: () => localGet("/_localstack/health"),
    async buckets() {
      const result = await s3.send(new ListBucketsCommand({}), signal());
      return (result.Buckets ?? []).map(b => ({ name: b.Name, created: b.CreationDate }));
    },
    async objects(bucket: string, prefix: string, token?: string) {
      const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, Delimiter: "/", MaxKeys: 200, ContinuationToken: token }), signal());
      return { folders: (r.CommonPrefixes ?? []).map(p => p.Prefix!), objects: (r.Contents ?? []).map(o => ({ key: o.Key!, size: o.Size ?? 0, modified: o.LastModified, etag: o.ETag })), next: r.NextContinuationToken };
    },
    async scan(bucket: string, prefix: string, search: string, token?: string) {
      // One bounded page per request. No delimiter: include nested objects.
      const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, MaxKeys: 1000, ContinuationToken: token }), signal());
      const objects = (r.Contents ?? []).map(o => ({ key: o.Key!, size: o.Size ?? 0, modified: o.LastModified }));
      const needle = search.toLowerCase();
      const dates=objects.flatMap(o=>o.modified?[o.modified.toISOString()]:[]).sort();
      return { oldest:dates[0], newest:dates.at(-1), count: objects.length, bytes: objects.reduce((n,o)=>n+o.size,0), matches: search ? objects.filter(o=>o.key.toLowerCase().includes(needle)) : [], next: r.NextContinuationToken };
    },
    async activity(bucket:string,prefix:string){
      const objects:ActivityObject[]=[];let token:string|undefined;
      const deadline=Date.now()+20000;let pages=0;let partial=false;
      do{
        const remaining=deadline-Date.now();
        if(remaining<=0){partial=true;break;}
        let r;
        try{r=await s3.send(new ListObjectsV2Command({Bucket:bucket,Prefix:prefix,MaxKeys:1000,ContinuationToken:token}),{abortSignal:AbortSignal.timeout(Math.max(1,Math.min(remaining,12000)))});}
        catch(e){if(pages===0)throw e;partial=true;break;}
        objects.push(...(r.Contents??[]).flatMap(o=>o.Key&&!o.Key.endsWith("/")?[{key:o.Key,size:o.Size??0,modified:o.LastModified?.toISOString()}]:[]));
        pages++;
        if(r.NextContinuationToken&&r.NextContinuationToken===token){partial=true;break;}
        token=r.NextContinuationToken;
      }while(token&&pages<20);
      return {...summarizeActivity(objects,prefix),partial:partial||!!token,scannedAt:new Date().toISOString()};
    },
    async metadata(bucket: string, key: string, version?: string) {
      const r = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key, VersionId: version }), signal());
      return { size: r.ContentLength ?? 0, type: r.ContentType, modified: r.LastModified, etag: r.ETag, version: r.VersionId, metadata: r.Metadata };
    },
    async preview(bucket: string, key: string, version?: string) {
      const meta = await this.metadata(bucket, key, version);
      if (!meta.size) return { ...meta, text: "", truncated: false, binary: false };
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, VersionId: version, Range: "bytes=0-" + (PREVIEW_LIMIT - 1), IfMatch: meta.etag }), signal());
      if (!r.Body) throw new Error("Empty object response");
      const chunks: Buffer[] = [];
      let size = 0;
      const body = r.Body as Readable;
      for await (const chunk of body) {
        const bytes = Buffer.from(chunk);
        const remaining = PREVIEW_LIMIT - size;
        chunks.push(bytes.subarray(0, remaining));
        size += Math.min(bytes.length, remaining);
        if (size >= PREVIEW_LIMIT) { body.destroy(); break; }
      }
      const bytes = Buffer.concat(chunks);
      let text = "";
      let binary = bytes.includes(0);
      if (!binary) {
        try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: meta.size > bytes.length }); }
        catch { binary = true; }
      }
      return { ...meta, text, binary, truncated: meta.size > bytes.length };
    },
    async download(bucket: string, key: string, version?: string) {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, VersionId: version }), { abortSignal: AbortSignal.timeout(120000) });
      if (!r.Body) throw new Error("Empty object response");
      return { stream: r.Body as Readable, length: r.ContentLength };
    },
    async versions(bucket: string, key: string, keyMarker?: string, versionMarker?: string) {
      const r = await s3.send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: key, MaxKeys: 200, KeyMarker: keyMarker, VersionIdMarker: versionMarker }), signal());
      return { versions: (r.Versions ?? []).filter(v => v.Key === key).map(v => ({ id: v.VersionId, latest: v.IsLatest, size: v.Size, modified: v.LastModified })), deleteMarkers: (r.DeleteMarkers ?? []).filter(v => v.Key === key).map(v => ({ id: v.VersionId, latest: v.IsLatest, modified: v.LastModified })), nextKey: r.NextKeyMarker, nextVersion: r.NextVersionIdMarker };
    },
    async queues(token?: string) {
      const regions=await discoverRegions();
      let pending:Record<string,string|undefined>=Object.fromEntries(regions.map(r=>[r,undefined]));
      if(token){
        const decoded=JSON.parse(token) as Record<string,string>;
        pending=Object.fromEntries(Object.entries(decoded).filter(([r,t])=>regions.includes(r)&&typeof t==="string"));
      }
      const next:Record<string,string>={};
      const errors:{region:string;message:string}[]=[];
      const found:{region:string;url:string}[]=[];
      await Promise.all(Object.entries(pending).map(async([r,t])=>{
        try{
          const result=await sqsFor(r).send(new ListQueuesCommand({MaxResults:50,NextToken:t}),signal());
          for(const url of result.QueueUrls??[])found.push({region:r,url});
          if(result.NextToken)next[r]=result.NextToken;
        }catch(e){errors.push({region:r,message:e instanceof Error?e.message:String(e)});}
      }));
      if(errors.length===Object.keys(pending).length&&errors.length)throw Error("Queue listing failed in all checked regions: "+errors[0].message);
      const rows=[];
      for(let i=0;i<found.length;i+=8){
        rows.push(...await Promise.all(found.slice(i,i+8).map(async({region:r,url})=>{
          const name=url.split("/").filter(Boolean).at(-1)!;
          try{
            const result=await sqsFor(r).send(new GetQueueAttributesCommand({QueueUrl:url,AttributeNames:["All"]}),signal());
            return {name,url,region:r,attributes:result.Attributes??{}};
          }catch(e){return {name,url,region:r,error:e instanceof Error?e.message:"Attributes unavailable",attributes:{}};}
        })));
      }
      rows.sort((a,b)=>a.name.localeCompare(b.name)||a.region.localeCompare(b.region));
      return {queues:rows,next:Object.keys(next).length?JSON.stringify(next):undefined,regions:Object.keys(pending),errors};
    },
    async queue(name: string, r=region) {
      const url=await queueUrl(name,r);
      const result=await sqsFor(r).send(new GetQueueAttributesCommand({QueueUrl:url,AttributeNames:["All"]}),signal());
      return {name,url,region:r,attributes:result.Attributes??{}};
    },
    async messages(name: string, r=region) {
      const url=await queueUrl(name,r);
      const params = new URLSearchParams({ QueueUrl: url, ShowInvisible: "true", ShowDelayed: "true" });
      // Never use ReceiveMessage on the actual queue: this endpoint is non-consuming.
      const response = await localGet("/_aws/sqs/messages?" + params);
      const all = normalizeMessages(response);
      return { total: all.length, messages: all.slice(0, 100).map(({ ReceiptHandle, ...message }) => message) };
    }
  };
}

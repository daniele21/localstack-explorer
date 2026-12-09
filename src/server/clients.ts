import { S3Client, ListBucketsCommand, ListObjectsV2Command, HeadObjectCommand, GetObjectCommand, ListObjectVersionsCommand } from "@aws-sdk/client-s3";
import { SQSClient, ListQueuesCommand, GetQueueAttributesCommand, GetQueueUrlCommand } from "@aws-sdk/client-sqs";
import { Readable } from "node:stream";
import type { Config } from "./config";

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
  const sqs = new SQSClient({ ...base, useQueueUrlAsEndpoint: false });
  const signal = () => ({ abortSignal: AbortSignal.timeout(12000) });
  async function queueUrl(name: string) {
    if (!/^[a-zA-Z0-9_-]+(?:\.fifo)?$/.test(name)) throw new Error("Invalid queue name");
    const result = await sqs.send(new GetQueueUrlCommand({ QueueName: name }), signal());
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
      const r = await sqs.send(new ListQueuesCommand({ MaxResults: 50, NextToken: token }), signal());
      const urls = r.QueueUrls ?? [];
      const rows = [];
      for (let i = 0; i < urls.length; i += 8) {
        rows.push(...await Promise.all(urls.slice(i, i + 8).map(async url => {
          const name = url.split("/").filter(Boolean).at(-1)!;
          try {
            const result = await sqs.send(new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ["All"] }), signal());
            return { name, url, attributes: result.Attributes ?? {} };
          } catch (e) { return { name, url, error: e instanceof Error ? e.message : "Attributes unavailable", attributes: {} }; }
        })));
      }
      return { queues: rows, next: r.NextToken };
    },
    async queue(name: string) {
      const url=await queueUrl(name);
      const result=await sqs.send(new GetQueueAttributesCommand({QueueUrl:url,AttributeNames:["All"]}),signal());
      return {name,url,attributes:result.Attributes??{}};
    },
    async messages(name: string) {
      const url = await queueUrl(name);
      const params = new URLSearchParams({ QueueUrl: url, ShowInvisible: "true", ShowDelayed: "true" });
      // Never use ReceiveMessage on the actual queue: this endpoint is non-consuming.
      const response = await localGet("/_aws/sqs/messages?" + params);
      const all = normalizeMessages(response);
      return { total: all.length, messages: all.slice(0, 100).map(({ ReceiptHandle, ...message }) => message) };
    }
  };
}

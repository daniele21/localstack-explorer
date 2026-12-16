import express, { type Request, type Response, type NextFunction } from "express";
import { pipeline } from "node:stream/promises";
import { createClients } from "./clients";
import { createDatabaseBrowser,dataset } from "./database";
import { createTenantProvider } from "./tenant-provider";
import { isAllowedHost, type Config } from "./config";

class BadRequest extends Error {}
function param(req: Request, name: string, required = true): string | undefined {
  const value = req.query[name];
  if (value === undefined && !required) return undefined;
  if (typeof value !== "string" || (required && !value) || value.length > 8192) throw new BadRequest("Invalid " + name);
  return value;
}
export function createApp(config: Config, clients = createClients(config), provider = createTenantProvider()) {
  const app = express();
  const db=createDatabaseBrowser();
  app.locals.shutdownTenantProvider=provider.shutdown;
  function database(req:Request){const id=param(req,"profile")!,token=param(req,"session",false);return token?provider.browser(id,token):db;}
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const host = req.get("host");
    if (!isAllowedHost(host, config.port) || (req.get("origin") && req.get("origin") !== "http://" + host)) { res.status(403).json({ error: "Local access only" }); return; }
    res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
    next();
  });
  const api = express.Router();
  api.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    const lifecycle=req.method==="POST"&&(req.path==="/db/connect"||req.path==="/db/disconnect"||req.path==="/db/inspect");
    if (req.method !== "GET"&&!lifecycle) { res.status(405).json({ error: "Read-only API" }); return; }
    if(lifecycle&&(req.get("origin")!=="http://"+req.get("host")||req.get("x-explorer-intent")!=="tenant-session")){res.status(403).json({error:"Explicit same-origin connection required"});return;}
    // Reject cross-site subresource requests even without an Origin header.
    const site = req.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") { res.status(403).json({ error: "Same-origin requests only" }); return; }
    next();
  });
  api.get("/db/profiles",(_req,res)=>{res.json(db.profiles());});
  api.get("/db/catalog",async(req,res)=>{res.json(await provider.catalog(param(req,"refresh",false)==="1"));});
  api.post("/db/inspect",async(req,res)=>{res.json(await provider.inspect(param(req,"id")!));});
  api.post("/db/connect",async(req,res)=>{const controller=new AbortController();res.once("close",()=>{if(!res.writableEnded)controller.abort();});res.json(await provider.connect(param(req,"id")!,controller.signal,param(req,"applicationAcknowledged",false)==="1"));});
  api.post("/db/disconnect",async(req,res)=>{await provider.close(param(req,"session")!);res.json({closed:true});});
  api.get("/db/organization-page",async(req,res)=>{
    const id=param(req,"profile")!,token=param(req,"session")!;
    if(req.get("x-explorer-intent")!=="organization-index")throw new BadRequest("Explicit organization load required");
    res.json(await provider.browser(id,token).organizationPage(id,param(req,"dataset")!,param(req,"after",false),param(req,"afterJob",false)));
  });
  api.get("/db/associations",async(req,res)=>{
    const id=param(req,"profile")!,token=param(req,"session")!;
    res.json(await provider.browser(id,token).associations(id,param(req,"page",false)??"0"));
  });
  api.get("/db/export-preview",async(req,res)=>{
    const id=param(req,"profile")!,token=param(req,"session")!;
    const result=provider.browser(id,token).exportAssociations(id);
    res.json({count:result.count,partial:true});
  });
  api.get("/db/export-all",async(req,res)=>{
    const id=param(req,"profile")!,token=param(req,"session")!;
    if(req.get("x-explorer-intent")!=="association-export-all")throw new BadRequest("Explicit full export required");
    const controller=new AbortController();res.once("close",()=>{if(!res.writableEnded)controller.abort();});
    const result=await provider.browser(id,token).exportAllAssociations(id,controller.signal);
    if(controller.signal.aborted)return;
    res.set({"Content-Type":"text/csv; charset=utf-8","Content-Disposition":"attachment; filename=associations-"+id+".csv","X-Export-Count":String(result.count)});
    res.send(result.csv);
  });
  api.get("/db/export",async(req,res)=>{
    const id=param(req,"profile")!,token=param(req,"session")!;
    if(req.get("x-explorer-intent")!=="association-export")throw new BadRequest("Explicit export required");
    const result=provider.browser(id,token).exportAssociations(id);
    if(!result.count)throw new BadRequest("No associations loaded");
    res.set({"Content-Type":"text/csv; charset=utf-8","Content-Disposition":"attachment; filename=associations-"+id+".csv"});
    res.send(result.csv);
  });
  api.get("/db/activity",async(req,res)=>{res.json(provider.activity(param(req,"profile")!,param(req,"session")!));});
  // These routes never resolve a managed session or arbitrary connection URL.
  function localSkillProfile(req:Request){
    if(param(req,"session",false)!==undefined)throw new BadRequest("Managed sessions cannot browse local Skill Engine tables");
    return param(req,"profile")!;
  }
  api.get("/db/skill-catalog",async(req,res)=>{res.json(await db.skillCatalog(localSkillProfile(req)));});
  api.get("/db/skill-page",async(req,res)=>{res.json(await db.skillPage(localSkillProfile(req),param(req,"schema")!,param(req,"table")!,param(req,"page",false)??"0"));});
  api.get("/db/skill-detail",async(req,res)=>{res.json(await db.skillDetail(localSkillProfile(req),param(req,"schema")!,param(req,"table")!,param(req,"page")!,param(req,"index")!,param(req,"fingerprint")!));});
  api.get("/db/overview",async(req,res)=>{res.json(await database(req).overview(param(req,"profile")!));});
  api.get("/db/records",async(req,res)=>{res.json(await database(req).records(param(req,"profile")!,dataset(param(req,"dataset")!),param(req,"search",false)??"",param(req,"page",false)??"0"));});
  api.get("/db/detail",async(req,res)=>{res.json(await database(req).detail(param(req,"profile")!,dataset(param(req,"dataset")!),param(req,"id")!));});
  api.get("/health", async (_req, res) => { res.json({ endpoint: config.endpoint, region: config.region, health: await clients.health() }); });
  api.get("/s3/buckets", async (_req, res) => { res.json(await clients.buckets()); });
  api.get("/s3/objects", async (req, res) => { res.json(await clients.objects(param(req,"bucket")!, param(req,"prefix",false) ?? "", param(req,"token",false))); });
  api.get("/s3/scan", async (req, res) => { res.json(await clients.scan(param(req,"bucket")!, param(req,"prefix",false) ?? "", param(req,"search",false) ?? "", param(req,"token",false))); });
  api.get("/s3/activity",async(req,res)=>{res.json(await clients.activity(param(req,"bucket")!,param(req,"prefix",false)??""));});
  api.get("/s3/preview", async (req, res) => { res.json(await clients.preview(param(req,"bucket")!, param(req,"key")!, param(req,"version",false))); });
  api.get("/s3/versions", async (req, res) => { res.json(await clients.versions(param(req,"bucket")!, param(req,"key")!, param(req,"keyMarker",false), param(req,"versionMarker",false))); });
  api.get("/s3/download", async (req, res) => {
    const key = param(req,"key")!;
    const object = await clients.download(param(req,"bucket")!, key, param(req,"version",false));
    const filename = key.split("/").filter(Boolean).at(-1) || "object";
    res.set({ "Content-Type": "application/octet-stream", "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(filename).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16)), "Content-Security-Policy": "default-src 'none'; sandbox" });
    if (object.length !== undefined) res.set("Content-Length", String(object.length));
    res.on("close", () => object.stream.destroy());
    await pipeline(object.stream, res);
  });
  api.get("/sqs/queues", async (req, res) => { res.json(await clients.queues(param(req,"token",false))); });
  api.get("/sqs/queue", async (req,res)=>{res.json(await clients.queue(param(req,"name")!,param(req,"region",false)));});
  api.get("/sqs/messages", async (req, res) => { res.json(await clients.messages(param(req,"name")!,param(req,"region",false))); });
  api.use((_req, res) => { res.status(404).json({ error: "Unknown API route" }); });
  app.use("/api", api);
  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) { next(error); return; }
    res.status(error instanceof BadRequest ? 400 : 502).json({ error: error instanceof Error ? error.message : "LocalStack request failed" });
  });
  return app;
}

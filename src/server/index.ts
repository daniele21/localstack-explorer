import { createApp } from "./app";
import { readConfig } from "./config";
import express from "express";
import { resolve } from "node:path";
import { createServer } from "node:http";
const config = readConfig();
const app = createApp(config);
const server = createServer(app);
if (process.argv.includes("--production")) {
  app.use(express.static(resolve("dist")));
  app.get("/", (_req, res) => res.sendFile(resolve("dist/index.html")));
} else {
  const { createServer: createVite } = await import("vite");
  const vite = await createVite({ server: { middlewareMode: true, hmr: { server } }, appType: "spa" });
  app.use(vite.middlewares);
}
let closing=false;
for(const signal of ["SIGINT","SIGTERM"] as const)process.once(signal,()=>{if(closing)return;closing=true;void Promise.resolve(app.locals.shutdownTenantProvider()).finally(()=>server.close(()=>process.exit(0)));setTimeout(()=>process.exit(1),20000).unref();});
server.listen(config.port, "127.0.0.1", () => console.log("LocalStack Explorer: http://127.0.0.1:" + config.port + " → " + config.endpoint + " (" + config.region + ")"));

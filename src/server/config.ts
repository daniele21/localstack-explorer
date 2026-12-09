export function localEndpoint(value: string) {
  const url = new URL(value);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.username || url.password || url.pathname !== "/" || url.search || url.hash)
    throw new Error("LOCALSTACK_ENDPOINT must be an HTTP loopback origin, e.g. http://127.0.0.1:4566");
  return url.origin;
}
export function readConfig(env = process.env) {
  const port = Number(env.EXPLORER_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid EXPLORER_PORT");
  const region = env.LOCALSTACK_REGION ?? "us-east-1";
  if (!/^[a-z0-9-]+$/.test(region)) throw new Error("Invalid region");
  return { port, region, endpoint: localEndpoint(env.LOCALSTACK_ENDPOINT ?? "http://127.0.0.1:4566"), credentials: {
    accessKeyId: env.LOCALSTACK_ACCESS_KEY_ID ?? "test",
    secretAccessKey: env.LOCALSTACK_SECRET_ACCESS_KEY ?? "test"
  }};
}
export type Config = ReturnType<typeof readConfig>;
export function isAllowedHost(host: string | undefined, port: number) {
  return host === "127.0.0.1:" + port || host === "localhost:" + port;
}

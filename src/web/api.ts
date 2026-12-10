export function apiUrl(path: string, params: Record<string, string | undefined> = {}) {
  const q = new URLSearchParams();
  for (const [k,v] of Object.entries(params)) if (v !== undefined) q.set(k,v);
  return "/api/" + path + (q.size ? "?" + q : "");
}
export async function api<T>(path: string, params?: Record<string, string | undefined>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(apiUrl(path, params), { signal, cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Request failed");
  return data as T;
}
export function pretty(value: unknown): string {
  if (typeof value === "string") {
    try { return JSON.stringify(JSON.parse(value), null, 2); } catch { return value; }
  }
  return JSON.stringify(value, null, 2) ?? "";
}
export function sizeLabel(n: number) {
  return n < 1024 ? n + " B" : n < 1048576 ? (n/1024).toFixed(1) + " KB" : (n/1048576).toFixed(1) + " MB";
}
export function dateLabel(s?: string) {
  if(!s)return "Not available";
  const d=new Date(s);
  if(Number.isNaN(d.getTime()))return s;
  return new Intl.DateTimeFormat("en-GB",{year:"numeric",month:"short",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23",timeZoneName:"short"}).format(d);
}

export async function tenantAction<T>(path:"connect"|"disconnect",params:Record<string,string>,signal?:AbortSignal):Promise<T>{
 const r=await fetch(apiUrl("db/"+path,params),{method:"POST",headers:{"X-Explorer-Intent":"tenant-session"},cache:"no-store",signal,keepalive:path==="disconnect"});
 const data=await r.json();if(!r.ok)throw Error(data.error??"Tenant connection failed");return data as T;
}

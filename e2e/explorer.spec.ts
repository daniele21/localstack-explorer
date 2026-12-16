import { test, expect } from "@playwright/test";
test.beforeEach(async({page})=>{
  await page.route("**/api/**",async route=>{
    const url=new URL(route.request().url()); const p=url.pathname;
    const object={key:"runs/example.json",size:13,modified:"2026-01-01T10:00:00Z"};
    const responses:Record<string,unknown>={
      "/api/health":{endpoint:"http://127.0.0.1:4566",region:"us-east-1",health:{version:"4.10.0",edition:"community",services:{s3:"running",sqs:"running",lambda:"disabled"}}},
      "/api/s3/buckets":[{name:"test-bucket"}],
      "/api/s3/activity":{count:1,bytes:13,groupCount:1,groups:[{prefix:"runs/",label:"Runs",count:1,bytes:13,oldest:object.modified,newest:object.modified,recent:[object]}],folders:[{prefix:"runs/",label:"Runs",count:1,bytes:13,newest:object.modified}],recent:[object],partial:false,scannedAt:object.modified},
      "/api/s3/objects":url.searchParams.get("prefix")?{folders:[],objects:[object]}:{folders:["runs/"],objects:[]},
      "/api/s3/scan":{count:1,bytes:13,oldest:"2026-01-01T10:00:00Z",newest:"2026-01-01T10:00:00Z",matches:url.searchParams.get("search")?[object]:[]},
      "/api/s3/preview":{text:'{"hello":"x","runId":"run-123","jobTitle":"Data Scientist"}',modified:"2026-01-01T10:00:00Z",size:13,binary:false,truncated:false},
      "/api/s3/versions":{versions:[{id:"v1",latest:true}],deleteMarkers:[]},
      "/api/sqs/queues":{queues:[{name:"jobs-dlq",url:"http://127.0.0.1:4566/000000000000/jobs-dlq",attributes:{ApproximateNumberOfMessages:"1",ApproximateNumberOfMessagesNotVisible:"0",ApproximateNumberOfMessagesDelayed:"0"}}]},
      "/api/sqs/messages":{total:1,messages:[{MessageId:"m1",Body:'{"job":"test","runId":"run-123","s3Uri":"s3://test-bucket/runs/example.json"}',Attributes:{SentTimestamp:"1767261600000",ApproximateReceiveCount:"0"}}]}
    };
    if(p==="/api/s3/download")return route.fulfill({body:'{"hello":"x"}',headers:{"content-disposition":"attachment; filename=example.json","content-type":"application/octet-stream"}});
    if(!(p in responses))return route.fulfill({status:404,json:{error:"Unknown route"}});
    return route.fulfill({json:responses[p]});
  });
});
test("S3 navigation, recursive search, summary, JSON and download",async({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:"Folders",exact:true}).click();
  await page.getByRole("button",{name:"▸ runs/"}).click();
  await page.getByRole("button",{name:"▤ example.json"}).click();
  await expect(page.locator("pre.payload")).toContainText("hello");
  await page.getByRole("button",{name:"Tree",exact:true}).click();
  await expect(page.locator(".json-tree")).toContainText("hello");
  await page.getByRole("textbox",{name:"Find in preview"}).fill("hello");
  await expect(page.locator("mark")).toHaveText("hello");
  await page.getByRole("button",{name:"Versions",exact:true}).click();
  await expect(page.getByRole("button",{name:/Latest · v1/})).toBeVisible();
  const download=page.waitForEvent("download");
  await page.getByRole("link",{name:"Download"}).click();
  expect((await download).suggestedFilename()).toBe("example.json");
  await page.getByRole("textbox",{name:"Search full bucket"}).fill("example");
  await page.getByRole("button",{name:"Search",exact:true}).click();
  await expect(page.getByText("1 match for")).toBeVisible();
  await expect(page.getByText("Scan complete")).toBeVisible();
  await page.getByRole("button",{name:"Storage summary"}).click();
  await expect(page.getByText("Scan complete")).toBeVisible();
  await expect(page.getByText("Entire bucket · 1 object · 13 B · 1 page")).toBeVisible();
});
test("SQS inspection and compact health on mobile",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  await page.getByRole("button",{name:"SQS",exact:true}).click();
  await page.getByRole("button",{name:"jobs-dlq"}).click();
  await expect(page.getByText("Possible DLQ")).toBeVisible();
  await page.getByRole("button",{name:"Inspect messages"}).click();
  await page.getByText("m1",{exact:true}).click();
  await expect(page.locator("pre.payload")).toContainText("job");
  await page.getByRole("button",{name:"Health",exact:true}).click();
  await expect(page.getByText("4.10.0",{exact:true})).toBeVisible();
  await expect(page.getByText("REGION",{exact:true})).toHaveCount(0);
  await expect(page.getByText("lambda",{exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
test("API error is visible and retryable",async({page})=>{
  await page.route("**/api/health",route=>route.fulfill({status:502,json:{error:"Offline"}}));
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Offline");
  await page.unroute("**/api/health");
  // Restore the baseline mock after removing the override.
  await page.route("**/api/health",route=>route.fulfill({json:{endpoint:"http://127.0.0.1:4566",health:{version:"4.10.0",services:{s3:"running",sqs:"running"}}}}));
  await page.getByRole("button",{name:"Retry"}).click();
  await expect(page.getByRole("status").filter({hasText:/^Connected$/})).toBeVisible();
});

test("local brand assets and responsive sidebar",async({page})=>{
  await page.goto("/");
  const icon=page.locator(".brand img");
  await expect(icon).toBeVisible();
  await expect.poll(()=>icon.evaluate((img:HTMLImageElement)=>img.complete&&img.naturalWidth>0)).toBe(true);
  await expect(page.locator(".brand-name")).toHaveText("InfraLens");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href","/brand/favicon.svg");
  for(const name of ["favicon.svg","icon.svg","mark.svg","logo-light.svg","logo-dark.svg","logo-mono.svg"]){
    const res=await page.request.get("/brand/"+name);
    expect(res.ok()).toBe(true);
    expect(res.headers()["content-type"]).toContain("image/svg+xml");
    expect(await res.text()).toContain("<svg");
  }
  await expect(page.getByRole("button",{name:"SQS",exact:true})).toBeVisible();
  await page.screenshot({path:"test-results/brand-desktop.png"});
  await page.setViewportSize({width:390,height:844});
  await expect(icon).toBeVisible();
  await expect(page.getByRole("button",{name:"Health",exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({path:"test-results/brand-mobile.png"});
});

test("resource context, timestamps and direct navigation",async({page})=>{
  await page.goto("/#tab=sqs&queue=jobs-dlq");
  await page.getByRole("button",{name:"Inspect messages"}).click();
  await page.getByText("m1",{exact:true}).click();
  await expect(page.getByText("Sent to SQS",{exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"run-123",exact:true})).toBeVisible();
  await page.getByRole("link",{name:"s3://test-bucket/runs/example.json",exact:true}).click();
  await expect(page.getByText("Data Scientist",{exact:true})).toBeVisible();
  await expect(page.getByText("Last modified (S3)",{exact:true}).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("Data Scientist",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"run-123",exact:true}).click();
  await expect(page.getByText("Scan complete",{exact:true})).toBeVisible();
  await expect(page.getByText("Newest object modification",{exact:true})).toBeVisible();
});

test("activity is the default and folder dates are derived from object listings",async({page})=>{
 await page.goto("/");
 await expect(page.getByRole("heading",{name:"Recent activity"})).toBeVisible();
 await expect(page.getByRole("columnheader",{name:"Latest activity"})).toBeVisible();
 await page.getByRole("button",{name:"Runs",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Runs · latest 1 objects"})).toBeVisible();
 await page.getByRole("button",{name:"Browse group"}).click();
 await expect(page.getByRole("button",{name:"▤ example.json"})).toBeVisible();
});

test("database profiles require explicit connect and switch without retaining prior tenant records",async({page})=>{
 let requested:string[]=[];
 const pageErrors:string[]=[];page.on("pageerror",error=>pageErrors.push(error.message));
 await page.route("**/api/db/**",async route=>{
  const u=new URL(route.request().url()),id=u.searchParams.get("profile"),dataset=u.searchParams.get("dataset");
  if(u.pathname.endsWith("/catalog"))return route.fulfill({json:{enabled:false,tenants:[]}});
  if(u.pathname.endsWith("/profiles"))return route.fulfill({json:[{id:"a",label:"Tenant A",port:5433,database:"a"},{id:"b",label:"Tenant B",port:15432,database:"b"}]});
  requested.push(id??"");
  if(u.pathname.endsWith("/overview"))return route.fulfill({json:{database:id,readOnly:true,jobTitles:1,units:1}});
  if(u.pathname.endsWith("/records"))return route.fulfill({json:{total:1,rows:[{id:1,name:dataset==="units"?"Engineering":id==="a"?"Data Scientist":"Software Engineer",related_count:1,updated_at:"2026-01-01T10:00:00Z"}]}});
  if(u.pathname.endsWith("/detail"))return route.fulfill({json:{record:{id:1,name:dataset==="units"?"Engineering":"Data Scientist"},related:[{id:1,name:dataset==="units"?"Data Scientist":"Engineering"}],relatedTotal:1}});
  return route.fulfill({status:404,json:{error:"Unknown route"}});
 });
 await page.goto("/#tab=databases");
 await expect(page.getByRole("combobox",{name:"Tenant"})).toHaveValue("a");
 expect(requested).toEqual([]);
 await page.getByRole("button",{name:"Connect",exact:true}).click();
 await page.getByRole("button",{name:"Data Scientist",exact:true}).click();
 await page.getByRole("button",{name:/Engineering ↗/}).click();
 await expect(page.getByRole("heading",{name:"Engineering",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Switch tenant"}).click();
 await page.getByRole("combobox",{name:"Tenant"}).selectOption("b");
 await page.getByRole("button",{name:"Confirm switch",exact:true}).click();
 await expect(page.getByRole("button",{name:"Software Engineer",exact:true})).toBeVisible();
 expect(requested).toContain("a");expect(requested).toContain("b");expect(pageErrors).toEqual([]);
});

test("managed catalog search, explicit connection, tenant switching and disconnect",async({page})=>{
 const requests:string[]=[];
 await page.route("**/api/db/**",async route=>{
  const u=new URL(route.request().url()),id=u.searchParams.get("id"),profile=u.searchParams.get("profile"),session=u.searchParams.get("session");
  if(u.pathname.endsWith("/profiles"))return route.fulfill({json:[]});
  if(u.pathname.endsWith("/catalog"))return route.fulfill({json:{enabled:true,tenants:[{id:"a",label:"Alpha",available:true},{id:"b",label:"Beta",available:true},{id:"c",label:"Unavailable",available:false}]}});
  if(u.pathname.endsWith("/connect")){expect(route.request().method()).toBe("POST");requests.push("connect:"+id);return route.fulfill({json:{id,label:id==="a"?"Alpha":"Beta",token:"token-"+id,database:"db"}});}
  if(u.pathname.endsWith("/disconnect")){requests.push("disconnect:"+session);return route.fulfill({json:{closed:true}});}
  expect(session).toBe("token-"+profile);
  if(u.pathname.endsWith("/activity"))return route.fulfill({json:{active:true,startedAt:Date.now(),idleDeadline:Date.now()+120000,deadline:Date.now()+900000,tlsVerified:true,readOnlyVerified:true,connectionTiming:{totalMs:3200,catalogMs:1,overviewMs:400,transportMs:1500,topologyCacheHit:true},usage:{queries:2,maxQueries:60,pending:0,started:2,completed:2,failed:0,cancelled:0,blocked:0,rows:1,bytes:100,durationMs:10,events:[]}}});
  if(u.pathname.endsWith("/overview"))return route.fulfill({json:{database:"db",readOnly:true,jobTitles:1,units:1}});
  if(u.pathname.endsWith("/records"))return route.fulfill({json:{total:1,rows:[{id:1,name:profile==="a"?"Alpha role":"Beta role"}]}});
  return route.fulfill({status:404,json:{error:"Unknown route"}});
 });
 await page.goto("/#tab=databases");
 await page.getByRole("textbox",{name:"Search tenants"}).fill("Alpha");
 await page.getByRole("button",{name:"Alpha Available"}).click();
 expect(requests).toEqual([]);
 await page.getByRole("button",{name:"Connect",exact:true}).click();
 await expect(page.getByRole("button",{name:"Alpha role",exact:true})).toBeVisible();
 await expect(page.getByRole("heading",{name:"Security & Activity"})).toBeVisible();
 await expect(page.getByText("2 / 60 queries",{exact:true})).toBeVisible();
 await expect(page.getByRole("textbox",{name:"Search tenants"})).toHaveCount(0);
 await expect(page.getByRole("button",{name:"Refresh activity"})).not.toBeVisible();
 await page.locator(".db-security-disclosure > summary").click();
 await expect(page.getByText("Connection timing · 3.2 s")).toBeVisible();
 await page.getByText("Connection timing · 3.2 s").click();
 await expect(page.getByText("Topology cache",{exact:false})).toContainText("Hit");
 await page.getByRole("button",{name:"Refresh activity"}).click();
 await page.getByRole("button",{name:"Switch tenant"}).click();
 await page.getByRole("textbox",{name:"Search tenants"}).fill("Beta");
 await page.getByRole("button",{name:"Beta Available"}).click();
 await expect(page.getByRole("button",{name:"Alpha role",exact:true})).toBeVisible();
 expect(requests).toEqual(["connect:a"]);
 await page.getByRole("button",{name:"Confirm switch",exact:true}).click();
 await expect(page.getByRole("button",{name:"Beta role",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Disconnect",exact:true}).click();
 await expect.poll(()=>requests).toEqual(["connect:a","disconnect:token-a","connect:b","disconnect:token-b"]);
});

test("blocked tenant can be selected for explicit metadata checks but never connected",async({page})=>{
 let inspections=0,connects=0;
 await page.route("**/api/db/**",async route=>{
  const u=new URL(route.request().url());
  if(u.pathname.endsWith("/profiles"))return route.fulfill({json:[]});
  if(u.pathname.endsWith("/catalog"))return route.fulfill({json:{enabled:true,tenants:[{id:"candidate",label:"Candidate",available:false,mode:"platform",reason:"Not approved"}]}});
  if(u.pathname.endsWith("/inspect")){inspections++;expect(route.request().method()).toBe("POST");return route.fulfill({json:{id:"candidate",mode:"platform",checkedAt:Date.now(),connectAllowed:false,checks:[{id:"transport",status:"blocked",message:"Platform transport not qualified; no tunnel attempted"}]}});}
  if(u.pathname.endsWith("/connect"))connects++;
  return route.fulfill({status:404,json:{error:"Unknown route"}});
 });
 await page.goto("/#tab=databases");
 await page.getByRole("button",{name:"Candidate Not approved"}).click();
 await expect(page.getByRole("button",{name:"Connect",exact:true})).toBeDisabled();
 await expect(page.getByLabel("Connection requirements")).toContainText("Dedicated database reader");
 await expect(page.getByLabel("Connection requirements")).toContainText("No automatic credential fallback or provisioning");
 expect(inspections).toBe(0);
 await page.getByText("Access diagnostics",{exact:true}).click();
 await page.getByRole("button",{name:"Run access checks"}).click();
 await expect(page.getByText("Platform transport not qualified; no tunnel attempted")).toBeVisible();
 expect(inspections).toBe(1);expect(connects).toBe(0);
});

test("application-mode tenant requires explicit acknowledgment before connecting",async({page})=>{
 let connects=0;
 await page.route("**/api/db/**",async route=>{
  const u=new URL(route.request().url());
  if(u.pathname.endsWith("/profiles"))return route.fulfill({json:[]});
  if(u.pathname.endsWith("/catalog"))return route.fulfill({json:{enabled:true,tenants:[{id:"fixture",label:"Fixture",available:true,mode:"platform",authMode:"application-readonly"}]}});
  if(u.pathname.endsWith("/connect")){connects++;expect(u.searchParams.get("applicationAcknowledged")).toBe("1");return route.fulfill({json:{id:"fixture",label:"Fixture",token:"fixture-token",database:"postgres",authMode:"application-readonly"}});}
  if(u.pathname.endsWith("/overview"))return route.fulfill({json:{database:"postgres",readOnly:true}});
  if(u.pathname.endsWith("/records"))return route.fulfill({json:{rows:[{id:1,name:"Fixture role"}],hasMore:false}});
  if(u.pathname.endsWith("/activity"))return route.fulfill({json:{active:true,startedAt:Date.now(),idleDeadline:Date.now()+120000,deadline:Date.now()+900000,tlsVerified:true,readOnlyVerified:true,authMode:"application-readonly",usage:{queries:1,maxQueries:60,pending:0,started:1,completed:1,failed:0,cancelled:0,blocked:0,rows:1,bytes:100,durationMs:10,events:[]}}});
  return route.fulfill({json:{closed:true}});
 });
 await page.goto("/#tab=databases");
 await page.getByRole("button",{name:"Fixture Available"}).click();
 const connect=page.getByRole("button",{name:"Connect",exact:true});
 await expect(connect).toBeDisabled();expect(connects).toBe(0);
 await page.getByRole("checkbox",{name:/I am authorized to use this tenant/}).check();
 await connect.click();
 await expect(page.getByRole("button",{name:"Fixture role",exact:true})).toBeVisible();
 await expect(page.getByText("Restricted reads · Application credential may have database write privileges.")).toBeVisible();
 expect(connects).toBe(1);
});

test("full association export works before any association pages are loaded",async({page})=>{
 let exports=0;
 await page.route("**/api/db/**",async route=>{
  const u=new URL(route.request().url());
  if(u.pathname.endsWith("/profiles"))return route.fulfill({json:[]});
  if(u.pathname.endsWith("/catalog"))return route.fulfill({json:{enabled:true,tenants:[{id:"fixture",label:"Fixture",available:true}]}});
  if(u.pathname.endsWith("/connect"))return route.fulfill({json:{id:"fixture",label:"Fixture",token:"fixture-token",database:"postgres"}});
  if(u.pathname.endsWith("/overview"))return route.fulfill({json:{database:"postgres",readOnly:true}});
  if(u.pathname.endsWith("/records"))return route.fulfill({json:{rows:[],hasMore:false}});
  if(u.pathname.endsWith("/activity"))return route.fulfill({json:{active:true,startedAt:Date.now(),idleDeadline:Date.now()+120000,deadline:Date.now()+900000,tlsVerified:true,readOnlyVerified:true,usage:{queries:1,maxQueries:60,pending:0,started:1,completed:1,failed:0,cancelled:0,blocked:0,rows:0,bytes:0,durationMs:0,events:[]}}});
  if(u.pathname.endsWith("/export-all")){exports++;expect(route.request().headers()["x-explorer-intent"]).toBe("association-export-all");return route.fulfill({headers:{"Content-Type":"text/csv","X-Export-Count":"725"},body:"Azienda,Unita,JobTitle\r\n"});}
  return route.fulfill({json:{closed:true}});
 });
 await page.goto("/#tab=databases");
 await page.getByRole("button",{name:"Fixture Available"}).click();
 await page.getByRole("button",{name:"Connect",exact:true}).click();
 await page.getByRole("button",{name:"Export associations CSV",exact:true}).click();
 const button=page.getByRole("button",{name:"Download all CSV"});
 await expect(button).toBeDisabled();expect(exports).toBe(0);
 await page.getByRole("checkbox",{name:/I am authorized to save/}).check();
 const download=page.waitForEvent("download");await button.click();
 expect((await download).suggestedFilename()).toBe("associations-fixture.csv");
 await expect(page.getByText("725 associations exported · complete traversal")).toBeVisible();expect(exports).toBe(1);
});

test("database workspace keeps browsing primary and fits mobile without overflow",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/db/**",async route=>{
  const u=new URL(route.request().url());
  if(u.pathname.endsWith("/profiles"))return route.fulfill({json:[]});
  if(u.pathname.endsWith("/catalog"))return route.fulfill({json:{enabled:true,tenants:[{id:"fixture",label:"Fixture",available:true}]}});
  if(u.pathname.endsWith("/connect"))return route.fulfill({json:{id:"fixture",label:"Fixture",token:"fixture-token",database:"postgres"}});
  if(u.pathname.endsWith("/overview"))return route.fulfill({json:{database:"postgres",readOnly:true}});
  if(u.pathname.endsWith("/records"))return route.fulfill({json:{rows:[{id:1,name:"Long synthetic organizational role name for responsive layout"},{id:2,name:"Finance Manager"}],hasMore:false}});
  if(u.pathname.endsWith("/detail"))return route.fulfill({json:{record:{id:2,name:"Finance Manager"},related:[{id:3,name:"Finance"}]}});
  if(u.pathname.endsWith("/activity"))return route.fulfill({json:{active:true,startedAt:Date.now(),idleDeadline:Date.now()+120000,deadline:Date.now()+900000,tlsVerified:true,readOnlyVerified:true,usage:{queries:1,maxQueries:60,pending:0,started:1,completed:1,failed:0,cancelled:0,blocked:0,rows:2,bytes:100,durationMs:10,events:[]}}});
  return route.fulfill({json:{closed:true}});
 });
 await page.goto("/#tab=databases");
 await page.getByRole("button",{name:"Fixture Available"}).click();
 await page.getByRole("button",{name:"Connect",exact:true}).click();
 await expect(page.getByRole("button",{name:"Finance Manager",exact:true})).toBeVisible();
 await expect(page.getByRole("button",{name:"Download all CSV"})).not.toBeVisible();
 await expect(page.getByRole("button",{name:"Refresh activity"})).not.toBeVisible();
 await page.getByRole("textbox",{name:"Search records"}).fill("Finance");
 await expect(page.getByRole("button",{name:/Long synthetic/})).toHaveCount(0);
 await page.getByRole("button",{name:"Finance Manager",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Finance Manager",exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.screenshot({path:"test-results/brand-databases-mobile.png",fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:"test-results/brand-databases-desktop.png",fullPage:true});
});

test("organization explorer loads explicitly, shows hierarchy and cross-unit relations from index",async({page})=>{
 let indexReads=0;const pairs=[{unitId:1,jobId:7,unit:"Corporate",job:"Analyst"},{unitId:2,jobId:7,unit:"Finance",job:"Analyst"}];
 await page.route("**/api/db/**",async route=>{
  const u=new URL(route.request().url()),p=u.pathname;
  if(p.endsWith("/profiles"))return route.fulfill({json:[]});
  if(p.endsWith("/catalog"))return route.fulfill({json:{enabled:true,tenants:[{id:"fixture",label:"Fixture",available:true}]}});
  if(p.endsWith("/connect"))return route.fulfill({json:{id:"fixture",label:"Fixture",token:"fixture-token",database:"postgres"}});
  if(p.endsWith("/overview"))return route.fulfill({json:{database:"postgres",readOnly:true}});
  if(p.endsWith("/records"))return route.fulfill({json:{rows:[],hasMore:false}});
  if(p.endsWith("/organization-page")){indexReads++;expect(route.request().headers()["x-explorer-intent"]).toBe("organization-index");return route.fulfill({json:{rows:u.searchParams.get("dataset")==="units"?[{id:1,name:"Corporate",parent_id:null},{id:2,name:"Finance",parent_id:1}]:u.searchParams.get("dataset")==="job-titles"?[{id:7,name:"Analyst"},{id:8,name:"Unassigned"}]:pairs,hasMore:false}});}
  if(p.endsWith("/activity"))return route.fulfill({json:{active:true,startedAt:Date.now(),idleDeadline:Date.now()+120000,deadline:Date.now()+900000,tlsVerified:true,readOnlyVerified:true,usage:{queries:1,maxQueries:60,pending:0,started:1,completed:1,failed:0,cancelled:0,blocked:0,rows:0,bytes:0,durationMs:0,events:[]}}});
  return route.fulfill({json:{closed:true}});
 });
 await page.goto("/#tab=databases");
 await page.getByRole("button",{name:"Fixture Available"}).click();
 await page.getByRole("button",{name:"Connect",exact:true}).click();
 await page.getByRole("button",{name:"Organization explorer"}).click();
 expect(indexReads).toBe(0);
 await page.getByRole("button",{name:"Load organization",exact:true}).click();
 await expect(page.getByText("Complete coverage",{exact:true})).toBeVisible();expect(indexReads).toBe(3);
 await page.getByRole("button",{name:"Organization",exact:true}).click();
 await page.getByRole("button",{name:"Expand Corporate"}).click();
 await page.getByRole("button",{name:"Finance",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Finance",exact:true})).toBeVisible();
 await page.getByRole("button",{name:/Analyst.*2 units/}).click();
 await expect(page.getByRole("heading",{name:"Analyst",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"← Back"}).click();
 await expect(page.getByRole("heading",{name:"Finance",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Close detail"}).click();
 await page.getByRole("button",{name:"Job titles",exact:true}).click();
 await page.getByLabel("Role association filter").selectOption("multi");
 await expect(page.getByRole("button",{name:"Analyst",exact:true})).toBeVisible();
 await expect(page.getByRole("button",{name:"Unassigned",exact:true})).toHaveCount(0);
 await page.getByRole("button",{name:"Associations",exact:true}).click();
 await page.getByRole("button",{name:"Matrix",exact:true}).click();
 await expect(page.locator(".org-matrix-cell.cross")).toHaveCount(2);
 expect(indexReads).toBe(3);
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("Skill Engine local schema browsing, JSON inspection and switching back to a tenant",async({page})=>{
 const requests:string[]=[];
 const fingerprint="a".repeat(32);
 const profiles=[{id:"skill-engine-local",label:"Skill Engine · Local PostgreSQL",kind:"skill-engine",port:5433,database:"talentware_skill_engine_local"},{id:"demo",label:"Demo tenant",port:5432,database:"demo"}];
 const tables=[{schema:"skill_engine_execution",name:"generation_run",columns:[{name:"id",type:"uuid"},{name:"status",type:"text"},{name:"payload",type:"jsonb"}],primaryKey:["id"]},{schema:"skill_engine_storage",name:"artifact",columns:[{name:"id",type:"uuid"}],primaryKey:["id"]}];
 await page.route("**/api/db/**",async route=>{
  const u=new URL(route.request().url()),id=u.searchParams.get("profile"),path=u.pathname;
  if(path.endsWith("/catalog"))return route.fulfill({json:{enabled:true,tenants:[]}});
  if(path.endsWith("/profiles"))return route.fulfill({json:profiles});
  requests.push(path+":"+id);
  if(path.endsWith("/skill-catalog"))return route.fulfill({json:{database:profiles[0].database,readOnly:true,tables}});
  if(path.endsWith("/skill-page"))return route.fulfill({json:{columns:["id","status"],rows:[{fingerprint,cells:[u.searchParams.get("page")==="1"?"run-previous":"run-latest","PAUSED"]}],hasMore:u.searchParams.get("page")==="0"}});
  if(path.endsWith("/skill-detail"))return route.fulfill({json:{text:'{"id":"run-latest","payload":{"step":"W3b","s3_uri":"s3://fixture-bucket/runs/example.json"}}',truncated:false}});
  if(path.endsWith("/overview"))return route.fulfill({json:{database:"demo",readOnly:true,jobTitles:1,units:1}});
  if(path.endsWith("/records"))return route.fulfill({json:{total:1,rows:[{id:1,name:"Tenant record"}]}});
  return route.fulfill({status:404,json:{error:"Unknown route"}});
 });
 await page.goto("/#tab=databases");
 await expect(page.getByRole("combobox",{name:"Tenant"})).toHaveValue("skill-engine-local");
 expect(requests).toEqual([]);
 await page.getByRole("button",{name:"Connect",exact:true}).click();
 await expect(page.getByRole("combobox",{name:"Skill Engine table"})).toHaveValue("skill_engine_execution.generation_run");
 await expect(page.getByText("PAUSED",{exact:true})).toBeVisible();
 await page.getByRole("button",{name:"View #1",exact:true}).click();
 await expect(page.locator("pre.payload")).toContainText("W3b");
 await expect(page.getByRole("link",{name:"s3://fixture-bucket/runs/example.json"})).toHaveAttribute("href",/#tab=s3&bucket=fixture-bucket/);
 await page.getByRole("button",{name:"Tree",exact:true}).click();
 await expect(page.locator(".json-tree")).toContainText("payload");
 await page.getByRole("button",{name:"Next",exact:true}).click();
 await expect(page.getByText("run-previous",{exact:true})).toBeVisible();
 await expect(page.getByRole("region",{name:"Skill Engine record details"})).toHaveCount(0);
 await page.getByRole("combobox",{name:"Skill Engine table"}).selectOption("skill_engine_storage.artifact");
 await expect(page.getByRole("heading",{name:"artifact",exact:true})).toBeVisible();
 await expect(page.getByText("run-latest",{exact:true})).toBeVisible();
 expect(requests.filter(r=>r.endsWith(":skill-engine-local")).every(r=>r.includes("/skill-"))).toBe(true);
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.getByRole("button",{name:"Switch tenant"}).click();
 await page.getByRole("combobox",{name:"Tenant"}).selectOption("demo");
 await page.getByRole("button",{name:"Confirm switch"}).click();
 await expect(page.getByRole("button",{name:"Tenant record"})).toBeVisible();
 await expect(page.getByRole("combobox",{name:"Skill Engine table"})).toHaveCount(0);
 expect(requests.filter(r=>r.endsWith(":demo")).every(r=>!r.includes("/skill-"))).toBe(true);
});

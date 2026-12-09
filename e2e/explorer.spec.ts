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
  await expect(page.locator(".brand-name")).toHaveText("LocalStackExplorer");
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

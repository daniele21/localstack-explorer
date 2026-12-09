import { defineConfig } from "@playwright/test";
export default defineConfig({testDir:"./e2e",use:{baseURL:"http://127.0.0.1:8787",browserName:"chromium",acceptDownloads:true,screenshot:"only-on-failure"},webServer:{command:"pnpm start",url:"http://127.0.0.1:8787",reuseExistingServer:false,timeout:30000}});

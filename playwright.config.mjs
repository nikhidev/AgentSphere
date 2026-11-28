import {defineConfig} from "@playwright/test";
export default defineConfig({testDir:"./e2e",use:{baseURL:process.env.AGENT_WEB_URL??"http://127.0.0.1:44280"},reporter:"list"});

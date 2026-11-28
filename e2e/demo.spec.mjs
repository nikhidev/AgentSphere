import {test,expect} from "@playwright/test";
async function login(page,role){
 await page.goto("/");
 await page.getByLabel("Email address").fill(role+"@agentsphere.test");
 await page.getByLabel("Password").fill(process.env.DEMO_PASSWORD);
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Workspace overview"})).toBeVisible();
}
test("owner can view usage and open a structured workflow",async({page})=>{
 await login(page,"owner");
 await expect(page.getByRole("region",{name:"Workspace agents"})).toContainText("Knowledge assistant");
 await expect(page.getByRole("region",{name:"Simulated billing"})).toBeVisible();
 if(process.env.AGENT_CAPTURE==="true")await page.screenshot({path:"output/evidence/dashboard.png"});
 await page.getByRole("button",{name:"Agents",exact:true}).click();
 await page.getByRole("button",{name:"Open agent"}).first().click();
 await expect(page.getByLabel("Step 1")).toBeVisible();
});
test("auditor can open audit but cannot queue on mobile",async({page})=>{
 await page.setViewportSize({width:390,height:844});await login(page,"auditor");
 await page.getByRole("button",{name:"Runs",exact:true}).click();
 await expect(page.getByRole("region",{name:"Execution history"})).toBeVisible();
 await expect(page.getByRole("button",{name:"Queue run"})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("platform administration shows a separate workspace directory",async({page})=>{
 await login(page,"admin");
 await page.getByRole("button",{name:"Tenants",exact:true}).click();
 await expect(page.getByRole("region",{name:"Tenant directory"})).toContainText("Cedar Workspace");
 await expect(page.getByRole("region",{name:"Provision a workspace"})).toBeVisible();
});

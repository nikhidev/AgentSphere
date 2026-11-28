import {hashPassword} from "../api/auth.mjs";
import {one,pool,transaction} from "../api/db.mjs";
const password=process.env.DEMO_PASSWORD;
if(!password||password.length<12)throw new Error("Set a local demo password.");
try{
 await transaction(async db=>{
  if(await one(db,"SELECT 1 FROM members WHERE email='owner@agentsphere.test'"))return;
  const tenant=await one(db,"INSERT INTO tenants(name,quota,plan) VALUES('Northstar Research',20000,'team') RETURNING id");
  const second=await one(db,"INSERT INTO tenants(name) VALUES('Cedar Workspace') RETURNING id");
  for(const role of ["owner","builder","operator","auditor","admin","observer"]){
   await db.query("INSERT INTO members(tenant_id,email,password_hash,role) VALUES($1,$2,$3,$4)",[role==="observer"?second.id:tenant.id,role+"@agentsphere.test",hashPassword(password),role==="observer"?"owner":role]);
  }
  await db.query("INSERT INTO allowed_tools VALUES($1,'count_words'),($1,'save_note')",[tenant.id]);
  for(const [name,steps] of [["Knowledge assistant",["retrieve","model"]],["Approval desk",["save_note","count_words"]]]){
   const agent=await one(db,"INSERT INTO agents(tenant_id,name) VALUES($1,$2) RETURNING id",[tenant.id,name]);
   await db.query("INSERT INTO versions(tenant_id,agent_id,number,prompt,steps) VALUES($1,$2,1,'Summarize workspace information briefly.',$3)",[tenant.id,agent.id,JSON.stringify(steps)]);
  }
 });
}finally{await pool.end();}

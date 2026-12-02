import {hashPassword} from "../api/auth.mjs";
import {one,pool,transaction} from "../api/db.mjs";
const roles = ["owner","builder","operator","auditor","admin","observer"];
const passwords=process.env.ACCOUNT_PASSWORDS?JSON.parse(process.env.ACCOUNT_PASSWORDS):Object.fromEntries(roles.map(role=>[role,process.env.DEMO_PASSWORD]));
const publicSignup=process.env.PUBLIC_SIGNUP==="true";
const minimum=publicSignup?16:10;
if(roles.some(role=>typeof passwords[role]!=="string"||passwords[role].length<minimum||passwords[role].length>128))throw new Error("Supply a valid password for each assigned account.");
if(publicSignup&&new Set(roles.map(role=>passwords[role])).size!==roles.length)throw new Error("Public deployments require different passwords for assigned accounts.");
try{
 await transaction(async db=>{
  if(await one(db,"SELECT 1 FROM members WHERE email='owner@agentsphere.test'"))return;
  const tenant=await one(db,"INSERT INTO tenants(name,quota,plan) VALUES('Northstar Research',20000,'team') RETURNING id");
  const second=await one(db,"INSERT INTO tenants(name) VALUES('Cedar Workspace') RETURNING id");
  for(const role of roles){
   await db.query("INSERT INTO members(tenant_id,email,password_hash,role) VALUES($1,$2,$3,$4)",[role==="observer"?second.id:tenant.id,role+"@agentsphere.test",hashPassword(passwords[role]),role==="observer"?"owner":role]);
  }
  await db.query("INSERT INTO allowed_tools VALUES($1,'count_words'),($1,'save_note')",[tenant.id]);
  for(const [name,steps] of [["Knowledge assistant",["retrieve","model"]],["Approval desk",["save_note","count_words"]]]){
   const agent=await one(db,"INSERT INTO agents(tenant_id,name) VALUES($1,$2) RETURNING id",[tenant.id,name]);
   await db.query("INSERT INTO versions(tenant_id,agent_id,number,prompt,steps) VALUES($1,$2,1,'Summarize workspace information briefly.',$3)",[tenant.id,agent.id,JSON.stringify(steps)]);
  }
 });
}finally{await pool.end();}

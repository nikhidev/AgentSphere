import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import {randomUUID,randomBytes,createHash} from "node:crypto";
import {z,ZodError} from "zod";
import {pool,one,rows,transaction} from "./db.mjs";
import {authRoutes,currentAccount,hashPassword} from "./auth.mjs";
import {event,gateway,modelBudget,stepsSchema} from "./engine.mjs";

const app=express(), root="/api/v1";
const route=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const allow=(user,...roles)=>{if(!roles.includes(user.role))fail(403,"This action requires a different role.");};
const uid=z.uuid(), title=z.string().trim().min(1).max(120), text=z.string().trim().min(1).max(1200);
const digest=token=>createHash("sha256").update(token).digest("hex");
const id=req=>uid.parse(req.params.id);
const audit=(db,u,action)=>db.query("INSERT INTO audit(tenant_id,actor_id,action) VALUES($1,$2,$3)",[u.tenant_id,u.id,action]);
function get(path,fn){app.get(root+path,route(async(req,res)=>res.json(await fn(req,req.user))));}
function post(path,fn,status=200){app.post(root+path,route(async(req,res)=>res.status(status).json(await fn(req,req.user))));}
app.disable("x-powered-by");
app.use(helmet(),cookieParser(),(req,res,next)=>{
 const started=Date.now();req.requestId=randomUUID();res.set("X-Request-Id",req.requestId).set("Cache-Control","no-store");
 res.on("finish",()=>console.log(JSON.stringify({requestId:req.requestId,method:req.method,path:req.path,status:res.statusCode,ms:Date.now()-started})));
 if(req.method==="POST"&&!req.is("application/json"))return next(Object.assign(new Error("Send JSON."),{status:415}));
 next();
},express.json({limit:"100kb"}));
app.get("/health",(_req,res)=>res.json({status:"ok"}));
app.get("/ready",route(async(_req,res)=>{await pool.query("SELECT 1 FROM tenants LIMIT 1");res.json({status:"ready"});}));
const attempts=new Map();
app.use([root+"/auth/login",root+"/auth/register"],(req,res,next)=>{
 const now=Date.now();for(const [ip,entry] of attempts)if(entry.until<=now)attempts.delete(ip);
 const entry=attempts.get(req.ip)??{until:now+60000,count:0};entry.count++;attempts.set(req.ip,entry);
 if(entry.count>25)return res.status(429).json({error:"Try again in one minute."});next();
});
authRoutes(app,route,fail);
app.use(root,(req,_res,next)=>Promise.resolve().then(async()=>{
 const key=req.get("Authorization")?.match(/^Bearer (as_[a-f0-9]{64})$/)?.[1];
 if(key){
  if(req.method!=="POST"||req.path!=="/runs")fail(403,"This API key only accepts run submissions.");
  req.user=await one(pool,"SELECT m.id,m.email,m.role,m.tenant_id FROM api_keys k JOIN members m ON m.id=k.actor_id AND m.tenant_id=k.tenant_id WHERE k.digest=$1 AND NOT k.revoked AND m.role='owner'",[digest(key)]);
 }else req.user=await currentAccount(req);
 if(!req.user)fail(401,"Sign in to continue.");next();
}).catch(next));
get("/me",(_req,u)=>u);
get("/tenant",(_req,u)=>one(pool,"SELECT id,name,quota,plan FROM tenants WHERE id=$1",[u.tenant_id]));
post("/tenant",(req,u)=>transaction(async db=>{
 allow(u,"owner");const v=z.object({name:title,quota:z.number().int().min(0).max(10000000),plan:z.enum(["starter","team"])}).parse(req.body);
 await db.query("SELECT id FROM tenants WHERE id=$1 FOR UPDATE",[u.tenant_id]);
 const usage=await one(db,totalsSql,[u.tenant_id]);
 if(v.quota<usage.used+usage.held)fail(409,"Quota cannot be lower than current usage and reservations.");
 const item=await one(db,"UPDATE tenants SET name=$1,quota=$2,plan=$3 WHERE id=$4 RETURNING id,name,quota,plan",[v.name,v.quota,v.plan,u.tenant_id]);await audit(db,u,"tenant.settings_changed");return item;
}));
get("/tenants",(_req,u)=>{allow(u,"admin");return rows(pool,"SELECT id,name,plan FROM tenants ORDER BY name LIMIT 100");});
post("/tenants",(req,u)=>transaction(async db=>{
 allow(u,"admin");
 const data=z.object({name:title,email:z.email().max(254).toLowerCase(),password:z.string().min(12).max(128)}).parse(req.body);
 const tenant=await one(db,"INSERT INTO tenants(name) VALUES($1) RETURNING id,name",[data.name]);
 await db.query("INSERT INTO members(tenant_id,email,password_hash,role) VALUES($1,$2,$3,'owner')",[tenant.id,data.email,hashPassword(data.password)]);
 await audit(db,u,"tenant.provisioned");
 return tenant;
}),201);
get("/agents",(_req,u)=>rows(pool,`SELECT a.id,a.name,v.number,v.id AS version_id,v.prompt,v.steps,v.provider FROM agents a
 LEFT JOIN LATERAL (SELECT * FROM versions WHERE agent_id=a.id AND tenant_id=a.tenant_id ORDER BY number DESC LIMIT 1) v ON true
 WHERE a.tenant_id=$1 ORDER BY a.name,a.id LIMIT 100`,[u.tenant_id]));
get("/agents/:id/versions",(req,u)=>rows(pool,"SELECT id,number,prompt,steps,provider,created_at FROM versions WHERE agent_id=$1 AND tenant_id=$2 ORDER BY number DESC LIMIT 100",[id(req),u.tenant_id]));
post("/agents",(req,u)=>transaction(async db=>{
 allow(u,"owner","builder");const {name}=z.object({name:title}).parse(req.body);
 const item=await one(db,"INSERT INTO agents(tenant_id,name) VALUES($1,$2) RETURNING id,name",[u.tenant_id,name]);await audit(db,u,"agent.created");return item;
}),201);
post("/agents/:id/versions",(req,u)=>transaction(async db=>{
 allow(u,"owner","builder");const v=z.object({prompt:text,steps:stepsSchema,provider:z.enum(["mock","ollama"]).default("mock")}).parse(req.body);
 const agent=await one(db,"SELECT id FROM agents WHERE id=$1 AND tenant_id=$2 FOR UPDATE",[id(req),u.tenant_id]);if(!agent)fail(404,"Agent unavailable.");
 const item=await one(db,`INSERT INTO versions(tenant_id,agent_id,number,prompt,steps,provider)
 VALUES($1,$2,(SELECT COALESCE(max(number),0)+1 FROM versions WHERE agent_id=$2),$3,$4,$5) RETURNING id,number`,[u.tenant_id,agent.id,v.prompt,JSON.stringify(v.steps),v.provider]);
 await audit(db,u,"agent.version_published");return item;
}),201);
get("/tools",(_req,u)=>rows(pool,"SELECT t.*,a.name IS NOT NULL AS enabled FROM tools t LEFT JOIN allowed_tools a ON a.name=t.name AND a.tenant_id=$1 ORDER BY t.name",[u.tenant_id]));
post("/tools/:name",(req,u)=>transaction(async db=>{
 allow(u,"owner");const name=z.enum(["count_words","save_note"]).parse(req.params.name),{enabled}=z.object({enabled:z.boolean()}).parse(req.body);
 if(enabled)await db.query("INSERT INTO allowed_tools VALUES($1,$2) ON CONFLICT DO NOTHING",[u.tenant_id,name]);
 else await db.query("DELETE FROM allowed_tools WHERE tenant_id=$1 AND name=$2",[u.tenant_id,name]);
 await audit(db,u,enabled?"tool.enabled":"tool.disabled");return {enabled};
}));
get("/documents",(_req,u)=>rows(pool,"SELECT id,title,status FROM documents WHERE tenant_id=$1 ORDER BY title,id",[u.tenant_id]));
const chunks=z.array(z.object({body:z.string().min(1).max(900),features:z.record(z.string().regex(/^\d{1,3}$/),z.number().min(0).max(1))})).min(1).max(26);
async function indexed(body){try{return chunks.parse((await gateway("/index",{body})).chunks);}catch{fail(422,"Text could not be indexed.");}}
async function insertChunks(db,u,id,index){
 await db.query("DELETE FROM chunks WHERE tenant_id=$1 AND document_id=$2",[u.tenant_id,id]);
 for(const [position,part] of index.entries())await db.query("INSERT INTO chunks VALUES($1,$2,$3,$4,$5)",[u.tenant_id,id,position,part.body,JSON.stringify(part.features)]);
}
post("/documents",async(req,u)=>{
 allow(u,"owner","builder");const v=z.object({title,body:z.string().trim().min(1).max(20000)}).parse(req.body);
 const index=await indexed(v.body);
 return transaction(async db=>{
  await db.query("SELECT id FROM tenants WHERE id=$1 FOR UPDATE",[u.tenant_id]);
  const {count}=await one(db,"SELECT count(*)::int AS count FROM documents WHERE tenant_id=$1",[u.tenant_id]);
  if(count>=20)fail(409,"This tenant has reached its 20-document limit.");
  const doc=await one(db,"INSERT INTO documents(tenant_id,title,body,status) VALUES($1,$2,$3,'ready') RETURNING id",[u.tenant_id,v.title,v.body]);
  await insertChunks(db,u,doc.id,index);await audit(db,u,"knowledge.indexed");return doc;
 });
},201);
post("/documents/:id/reindex",async(req,u)=>{
 allow(u,"owner","builder");const doc=await one(pool,"SELECT id,body FROM documents WHERE id=$1 AND tenant_id=$2",[id(req),u.tenant_id]);
 if(!doc)fail(404,"Document unavailable.");
 const result=await indexed(doc.body);
 return transaction(async db=>{
  await db.query("SELECT id FROM documents WHERE id=$1 AND tenant_id=$2 FOR UPDATE",[doc.id,u.tenant_id]);
  await insertChunks(db,u,doc.id,result);await audit(db,u,"knowledge.reindexed");return {chunks:result.length};
 });
});
const totalsSql=`SELECT COALESCE(sum(used),0)::int AS used,
 COALESCE(sum(CASE WHEN state IN ('queued','running','awaiting_approval') THEN reserved-used ELSE 0 END),0)::int AS held,
 count(*)::int AS runs
 FROM runs WHERE tenant_id=$1 AND month=date_trunc('month',current_date)::date`;
get("/usage",async(_req,u)=>{
 const usage=await one(pool,totalsSql,[u.tenant_id]),tenant=await one(pool,"SELECT quota,plan FROM tenants WHERE id=$1",[u.tenant_id]);
 return {...usage,...tenant,simulated_cost_micros:usage.used*2};
});
post("/runs",(req,u)=>transaction(async db=>{
 allow(u,"owner","operator","builder");
 const v=z.object({versionId:uid,requestKey:uid,input:text,maxUnits:z.number().int().min(0).max(4096)}).parse(req.body);
 const tenant=await one(db,"SELECT quota FROM tenants WHERE id=$1 FOR UPDATE",[u.tenant_id]);
 const seen=await one(db,"SELECT id,version_id,input,reserved,state FROM runs WHERE tenant_id=$1 AND actor_id=$2 AND request_key=$3",[u.tenant_id,u.id,v.requestKey]);
 if(seen){
  if(seen.version_id!==v.versionId||seen.input!==v.input)fail(409,"This request key is already in use.");
  return {id:seen.id,state:seen.state,replayed:true};
 }
 const version=await one(db,"SELECT id,steps FROM versions WHERE id=$1 AND tenant_id=$2",[v.versionId,u.tenant_id]);
 if(!version)fail(404,"Version unavailable.");
 const needed=version.steps.filter(step=>step==="model").length*modelBudget;
 if(v.maxUnits<needed)fail(409,"Run budget is below the version's maximum model cost.");
 const usage=await one(db,totalsSql,[u.tenant_id]);
 if(usage.used+usage.held+needed>tenant.quota)fail(409,"Monthly quota would be exceeded.");
 const item=await one(db,`INSERT INTO runs(tenant_id,version_id,actor_id,request_key,input,state,reserved,month)
 VALUES($1,$2,$3,$4,$5,'queued',$6,date_trunc('month',current_date)::date) RETURNING id,tenant_id,state`,[u.tenant_id,version.id,u.id,v.requestKey,v.input,needed]);
 await event(db,item,"queued","Accepted within the tenant quota.");return item;
}),201);
const runColumns="id,version_id,actor_id,state,cursor,reserved,used,output,error,created_at";
get("/runs",(_req,u)=>rows(pool,`SELECT id,version_id,actor_id,state,cursor,reserved,used,created_at FROM runs
 WHERE tenant_id=$1 ORDER BY created_at DESC,id LIMIT 100`,[u.tenant_id]));
get("/runs/:id",async(req,u)=>{
 const item=await one(pool,"SELECT "+runColumns+",CASE WHEN state='awaiting_approval' AND $3='owner' AND actor_id<>$4 THEN input END AS approval_preview FROM runs WHERE id=$1 AND tenant_id=$2",[id(req),u.tenant_id,u.role,u.id]);
 if(!item)fail(404,"Run unavailable.");
 if(["auditor","admin"].includes(u.role))item.output=null;
 return {...item,events:await rows(pool,"SELECT id,kind,detail,created_at FROM run_events WHERE tenant_id=$1 AND run_id=$2 ORDER BY id",[u.tenant_id,item.id])};
});
post("/runs/:id/decision",(req,u)=>transaction(async db=>{
 allow(u,"owner");const {approved}=z.object({approved:z.boolean()}).parse(req.body);
 const item=await one(db,"SELECT * FROM runs WHERE id=$1 AND tenant_id=$2 FOR UPDATE",[id(req),u.tenant_id]);
 if(!item)fail(404,"Run unavailable.");
 if(item.actor_id===u.id)fail(403,"A different owner must approve your run.");
 if(item.state!=="awaiting_approval")fail(409,"Run is not awaiting a decision.");
 await db.query("INSERT INTO decisions VALUES($1,$2,$3,$4,$5)",[u.tenant_id,item.id,item.cursor,u.id,approved]);
 const state=approved?"queued":"canceled";
 await db.query("UPDATE runs SET state=$1 WHERE id=$2",[state,item.id]);
 await event(db,item,approved?"approved":"declined",approved?"Owner accepted the scoped action.":"Owner declined the action.");
 await audit(db,u,"run.approval_decided");return {state};
}));
post("/runs/:id/cancel",(req,u)=>transaction(async db=>{
 allow(u,"owner","operator","builder");
 const item=await one(db,"SELECT * FROM runs WHERE id=$1 AND tenant_id=$2 FOR UPDATE",[id(req),u.tenant_id]);
 if(!item||(u.role!=="owner"&&item.actor_id!==u.id))fail(404,"Run unavailable.");
 if(!["queued","running","awaiting_approval"].includes(item.state))fail(409,"Run is already terminal.");
 await db.query("UPDATE runs SET state='canceled' WHERE id=$1",[item.id]);await event(db,item,"canceled","Run canceled.");return {state:"canceled"};
}));
app.get(root+"/runs/:id/events",route(async(req,res)=>{
 const run=await one(pool,"SELECT id FROM runs WHERE id=$1 AND tenant_id=$2",[id(req),req.user.tenant_id]);
 if(!run)fail(404,"Run unavailable.");
 const after=z.coerce.number().int().nonnegative().parse(req.get("Last-Event-ID")??req.query.after??0);
 const events=await rows(pool,"SELECT id,kind,detail,created_at FROM run_events WHERE tenant_id=$1 AND run_id=$2 AND id>$3 ORDER BY id",[req.user.tenant_id,run.id,after]);
 res.type("text/event-stream").send(events.map(item=>"id: "+item.id+"\ndata: "+JSON.stringify(item)+"\n\n").join("")+"retry: 1800\n\n");
}));
get("/notes",(_req,u)=>{
 allow(u,"owner","builder","operator");
 return rows(pool,"SELECT run_id,step,body FROM notes WHERE tenant_id=$1 ORDER BY run_id,step LIMIT 100",[u.tenant_id]);
});
get("/keys",(_req,u)=>{allow(u,"owner");return rows(pool,"SELECT id,label,revoked FROM api_keys WHERE tenant_id=$1 ORDER BY label LIMIT 100",[u.tenant_id]);});
post("/keys",(req,u)=>transaction(async db=>{
 allow(u,"owner");const {label}=z.object({label:title}).parse(req.body),key="as_"+randomBytes(32).toString("hex");
 const item=await one(db,"INSERT INTO api_keys(tenant_id,actor_id,digest,label) VALUES($1,$2,$3,$4) RETURNING id,label",[u.tenant_id,u.id,digest(key),label]);await audit(db,u,"api_key.created");return {...item,key,scope:"runs:submit"};
}),201);
post("/keys/:id/revoke",(req,u)=>transaction(async db=>{
 allow(u,"owner");const item=await one(db,"UPDATE api_keys SET revoked=true WHERE id=$1 AND tenant_id=$2 RETURNING id",[id(req),u.tenant_id]);if(!item)fail(404,"Key unavailable.");await audit(db,u,"api_key.revoked");return item;
}));
get("/audit",(_req,u)=>{
 allow(u,"owner","auditor","admin");
 return rows(pool,"SELECT action,created_at FROM audit WHERE tenant_id=$1 ORDER BY id DESC LIMIT 100",[u.tenant_id]);
});
app.use((_req,res)=>res.status(404).json({error:"Endpoint unavailable."}));
app.use((error,req,res,_next)=>{
 if(error instanceof ZodError)return res.status(400).json({error:"Invalid input.",fields:error.issues.map(x=>x.path.join(".")),requestId:req.requestId});
 const status=error.status??(error.code==="23505"?409:500);
 if(status>=500)console.error(JSON.stringify({requestId:req.requestId,code:error.code??error.name}));
 res.status(status).json({error:error.status&&status<500?error.message:"Service could not finish the request.",requestId:req.requestId});
});
export {app};
if(process.env.NODE_ENV!=="test"){
 const server=app.listen(Number(process.env.API_PORT??44281),process.env.API_HOST??"127.0.0.1");
 for(const signal of ["SIGINT","SIGTERM"])process.once(signal,()=>server.close(()=>pool.end()));
}

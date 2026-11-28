import {z} from "zod";
import {one,rows,transaction} from "./db.mjs";
export const modelBudget=2048;
export const stepsSchema=z.array(z.enum(["retrieve","model","count_words","save_note"])).min(1).max(6).refine(items=>items.filter(x=>x==="model").length<=2,"At most two model steps.");
export async function gateway(path,body){
 const result=await fetch((process.env.ANALYTICS_URL??"http://127.0.0.1:44282")+path,{
  method:"POST",headers:{"Content-Type":"application/json","X-Service-Key":process.env.SERVICE_KEY??""},body:JSON.stringify(body),signal:AbortSignal.timeout(4700)});
 if(!result.ok)throw Object.assign(new Error("Gateway unavailable or rejected input."),{status:503});
 return result.json();
}
export const event=(db,r,kind,detail)=>db.query("INSERT INTO run_events(tenant_id,run_id,kind,detail) VALUES($1,$2,$3,$4)",[r.tenant_id,r.id,kind,detail]);
const fail=(db,r,message,additional=0)=>db.query("UPDATE runs SET state='failed',error=$1,used=used+$2 WHERE id=$3",[message,additional,r.id]);
const outputSchema=z.object({text:z.string().min(1).max(1200),provider:z.enum(["mock","ollama","mock-fallback"]),units:z.number().int().min(0).max(modelBudget)});
export async function processNext(id=null){
 const outcome=await transaction(async db=>{
  const run=await one(db,`SELECT r.*,v.steps,v.prompt,v.provider FROM runs r JOIN versions v ON v.tenant_id=r.tenant_id AND v.id=r.version_id
   WHERE r.state='queued' AND ($1::uuid IS NULL OR r.id=$1) ORDER BY r.created_at,r.id LIMIT 1 FOR UPDATE OF r SKIP LOCKED`,[id]);
  if(!run)return false;
  if(Date.now()-new Date(run.created_at).getTime()>24*3600000){
   await fail(db,run,"Run expired.");await event(db,run,"failed","Run exceeded its 24-hour lifetime.");return true;
  }
  const step=run.steps[run.cursor];
  let context=run.context??"",output=run.output,used=0;
  if(step==="count_words"||step==="save_note"){
   const rule=await one(db,`SELECT t.approval FROM tools t JOIN allowed_tools a ON a.name=t.name AND a.tenant_id=$1
     WHERE t.name=$2 FOR SHARE OF a`,[run.tenant_id,step]);
   if(!rule){await fail(db,run,"Tool is not authorized.");await event(db,run,"blocked","Tool is absent from the tenant allowlist.");return true;}
   if(rule.approval){
    const approval=await one(db,"SELECT approved FROM decisions WHERE tenant_id=$1 AND run_id=$2 AND step=$3",[run.tenant_id,run.id,run.cursor]);
    if(!approval){
     await db.query("UPDATE runs SET state='awaiting_approval' WHERE id=$1",[run.id]);
     await event(db,run,"approval_requested","Owner approval required to save the original input as a private note.");return true;
    }
    if(!approval.approved){await fail(db,run,"Approval was declined.");return true;}
   }
   if(step==="save_note"){
    await db.query("INSERT INTO notes(tenant_id,run_id,step,body) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[run.tenant_id,run.id,run.cursor,run.input]);
    await event(db,run,"tool_completed","Private note saved once.");
   }else{
    output="Word count: "+run.input.trim().split(/\s+/).length;
    await event(db,run,"tool_completed","Counted words in the original input.");
   }
  }else if(step==="retrieve"){
   try{
    const chunks=await rows(db,`SELECT d.title,c.body,c.features FROM chunks c JOIN documents d ON d.tenant_id=c.tenant_id AND d.id=c.document_id
     WHERE c.tenant_id=$1 ORDER BY c.document_id,c.position LIMIT 600`,[run.tenant_id]);
    const result=await gateway("/retrieve",{query:run.input,chunks});
    const matches=z.array(z.object({title:z.string().max(120),excerpt:z.string().max(540)})).max(3).parse(result.matches);
    context=matches.map(m=>m.title+": "+m.excerpt).join("\n").slice(0,1800);
    await event(db,run,"retrieved","Matched "+matches.length+" tenant document chunks.");
   }catch{await fail(db,run,"Retrieval unavailable.");await event(db,run,"failed","Retrieval could not complete.");return true;}
  }else if(step==="model"){
   if(run.used+modelBudget>run.reserved){await fail(db,run,"Run budget exhausted.");await event(db,run,"blocked","The model step exceeded its reservation.");return true;}
   await db.query("UPDATE runs SET state='running',used=used+$1,started_at=now() WHERE id=$2",[modelBudget,run.id]);
   await event(db,run,"model_started","Reserved units were charged before contacting the provider.");
   return {model:run};
  }else{
   await fail(db,run,"Unsupported workflow step.");await event(db,run,"blocked","Unsupported workflow step.");return true;
  }
  const next=run.cursor+1, state=next===run.steps.length?"succeeded":"queued";
  await db.query("UPDATE runs SET cursor=$1,state=$2,context=$3,output=$4,used=used+$5 WHERE id=$6",[next,state,context,output,used,run.id]);
  if(state==="succeeded")await event(db,run,"succeeded","Workflow completed.");
  return true;
 });
 if(!outcome?.model)return outcome;
 const run=outcome.model;
 let result;
 try {
  result=outputSchema.parse(await gateway("/generate",{provider:run.provider,prompt:run.prompt,user_input:run.input,context:run.context??""}));
 }catch {
  result=null;
 }
 await transaction(async db=>{
  const current=await one(db,"SELECT state FROM runs WHERE id=$1 FOR UPDATE",[run.id]);
  if(current?.state!=="running")return;
  if(!result){
   await fail(db,run,"Model output unavailable or invalid.");
   await event(db,run,"failed","Model step failed. Charged units were retained.");return;
  }
  const cursor=run.cursor+1,state=cursor===run.steps.length?"succeeded":"queued";
  await db.query("UPDATE runs SET state=$1,cursor=$2,output=$3,used=used-$4+$5,started_at=NULL WHERE id=$6",[state,cursor,result.text,modelBudget,result.units,run.id]);
  await event(db,run,"model_completed","Provider "+result.provider+" used "+result.units+" units.");
  if(state==="succeeded")await event(db,run,"succeeded","Workflow completed.");
 });
 return true;
}

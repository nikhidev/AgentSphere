import {Queue,Worker} from "bullmq";
import {pool,rows,transaction} from "./db.mjs";
import {event,processNext} from "./engine.mjs";

const local=process.env.LOCAL_WORKER==="true";
const connection={host:process.env.REDIS_HOST??"127.0.0.1",maxRetriesPerRequest:null};
const queue=local?null:new Queue("agentsphere-runs",{connection});
const worker=local?null:new Worker("agentsphere-runs",job=>processNext(job.data.id),{connection,concurrency:2});
worker?.on("error",error=>console.error("Agent worker:",error.name));
queue?.on("error",error=>console.error("Agent queue:",error.name));
let busy=false;
const timer=setInterval(async()=>{
 if(busy)return;busy=true;
 try{
  await transaction(async db=>{
   const expired=await rows(db,`UPDATE runs SET state='failed',error='Run expired or provider worker did not return.'
     WHERE (state='running' AND started_at<now()-interval '30 seconds') OR
       (state='awaiting_approval' AND created_at<now()-interval '24 hours')
     RETURNING id,tenant_id`);
   for(const run of expired)await event(db,run,"failed","Run expired. Any charged model units were retained.");
  });
  if(local)await processNext();
  else{
   const runs=await rows(pool,"SELECT id,cursor FROM runs WHERE state='queued' ORDER BY created_at LIMIT 30");
   for(const run of runs)await queue.add("step",{id:run.id},{jobId:run.id+"_"+run.cursor,removeOnComplete:true,removeOnFail:true});
  }
 }catch(error){console.error("Run dispatch:",error.name);}finally{busy=false;}
},900);
for(const signal of ["SIGINT","SIGTERM"])process.once(signal,async()=>{clearInterval(timer);await worker?.close();await queue?.close();await pool.end();});

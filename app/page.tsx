"use client";
import {useState,type ReactNode,type FormEvent} from "react";
import {QueryClient,QueryClientProvider,useQuery,useQueryClient} from "@tanstack/react-query";

type User={id:string;role:string;email:string};
type Agent={id:string;name:string;version_id?:string;number?:number;prompt?:string;steps?:string[];provider?:string};
type Run={id:string;state:string;actor_id:string;reserved:number;used:number;output?:string;approval_preview?:string;error?:string;events?:{id:string;kind:string;detail:string}[]};
type Usage={used:number;held:number;runs:number;quota:number;plan:string;simulated_cost_micros:number};
type Tool={name:string;description:string;enabled:boolean;approval:boolean;schema_version:number};
type Action=(path:string,data:object,success?:string)=>Promise<boolean>;
const initialSteps=["retrieve","model"];
let refresh:Promise<Response>|null=null;
const field=(form:FormData,key:string)=>String(form.get(key)??"");
async function request<T>(path:string,body?:object,retry=true):Promise<T>{
 const res=await fetch("/api/v1"+path,body===undefined?{}:{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 if(res.status===401&&retry&&!path.startsWith("/auth/")){
  refresh??=fetch("/api/v1/auth/refresh",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}).finally(()=>{refresh=null;});
  if((await refresh).ok)return request<T>(path,body,false);
 }
 if(res.status===204)return undefined as T;
 const value=await res.json();if(!res.ok)throw new Error(value.error??"Request failed.");return value;
}
function useData<T>(path:string,enabled=true,interval=false){return useQuery({queryKey:[path],queryFn:()=>request<T>(path),enabled,retry:false,refetchInterval:interval?1500:false});}
function Panel({title,children}:{title:string;children:ReactNode}){return <section className="panel" aria-label={title}><h2>{title}</h2>{children}</section>}
function Field({name,label,type="text",initial}:{name:string;label:string;type?:string;initial?:string}){return <label>{label}<input name={name} type={type} defaultValue={initial} required/></label>}
function Choice({name,label,options}:{name:string;label:string;options:[string,string][]}){return <label>{label}<select name={name} required defaultValue=""><option value="">Choose…</option>{options.map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>}
function formWork(action:Action,path:string,body:(f:FormData)=>object,message?:string){
 return (event:FormEvent<HTMLFormElement>)=>{event.preventDefault();const form=event.currentTarget;void action(path,body(new FormData(form)),message).then(ok=>{if(ok)form.reset();});};
}
function Metric({label,value}:{label:string;value:string|number}){return <div className="metric"><p>{label}</p><strong>{value}</strong></div>}
function Portal(){
 const query=useQueryClient();
 const [tab,setTab]=useState("Overview"),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 const [creating,setCreating]=useState(false);
 const registration=useData<{registrationEnabled:boolean}>("/auth/config");
 const session=useData<User>("/me"),u=session.data;
 const tenant=useData<{name:string;quota:number;plan:string}>("/tenant",!!u);
 const usage=useData<Usage>("/usage",!!u,tab==="Overview"||tab==="Usage");
 const agents=useData<Agent[]>("/agents",!!u);
 const action:Action=async(path,data,message="Saved.")=>{
  setBusy(true);setStatus("");
  try{
   const result=await request<{key?:string}>(path,data);
   if(path==="/auth/logout"){setTab("Overview");query.clear();query.setQueryData(["/me"],null);}else await query.invalidateQueries();
   setStatus(result?.key?"Copy this one-time run key: "+result.key:message);return true;
  }catch(error){setStatus((error as Error).message);return false;}finally{setBusy(false);}
 };
 if(session.isPending)return <main><p>Loading workspace…</p></main>;
 if(!u)return <main className="login"><div className="brand"><span className="mark">A</span>AgentSphere</div><Panel title={creating?"Create a builder workspace":"Sign in"}>{status&&<p className="status" role="status">{status}</p>}<form key={String(creating)} onSubmit={formWork(action,creating?"/auth/register":"/auth/login",f=>({email:field(f,"email"),password:field(f,"password")}),"")}><Field name="email" label="Email address" type="email"/><Field name="password" label="Password" type="password"/>{creating&&<p>Use a password with at least 12 characters.</p>}<button className="primary" disabled={busy}>{creating?"Create account":"Sign in"}</button>{registration.data?.registrationEnabled&&<button type="button" disabled={busy} onClick={()=>{setCreating(!creating);setStatus("");}}>{creating?"Back to sign in":"Create an account"}</button>}</form></Panel></main>;
 const canBuild=["builder","owner"].includes(u.role),canRun=["operator","owner","builder"].includes(u.role);
 const tabs=["Overview","Agents","Knowledge","Tools","Runs","Usage",...(["owner","admin","auditor"].includes(u.role)?["Audit"]:[]),...(u.role==="owner"?["Settings"]:[]),...(u.role==="admin"?["Tenants"]:[])];
 return <div className="shell"><aside><div className="brand"><span className="mark">A</span>AgentSphere</div><nav aria-label="Workspace">{tabs.map(t=><button key={t} aria-current={tab===t?"page":undefined} onClick={()=>{setTab(t);setStatus("");}}>{t}</button>)}</nav></aside>
 <div><header><strong>{tenant.data?.name??"Workspace"}</strong><div className="row"><span className="badge">{u.role}</span><button className="secondary" disabled={busy} onClick={()=>void action("/auth/logout",{},"Signed out.")}>Sign out</button></div></header><main><h1>{tab==="Overview"?"Workspace overview":tab}</h1>{status&&<p className="status" role="status" style={{overflowWrap:"anywhere"}}>{status}</p>}
 {(tab==="Overview"||tab==="Usage")&&<div className="stack">{usage.data&&<><div className="grid"><Metric label="Units used" value={usage.data.used}/><Metric label="Reserved units" value={usage.data.held}/><Metric label="Monthly quota" value={usage.data.quota}/><Metric label="Runs this month" value={usage.data.runs}/></div><Panel title="Simulated billing"><p>{usage.data.plan} plan · ${(usage.data.simulated_cost_micros/1e6).toFixed(6)} in simulated charges</p></Panel></>}{tab==="Overview"&&<Panel title="Workspace agents">{agents.data?.map(a=><p className="line" key={a.id}>{a.name} · {a.number?"Version "+a.number:"No published version"}</p>)}</Panel>}</div>}
 {tab==="Agents"&&<Agents agents={agents.data??[]} edit={canBuild} action={action} busy={busy}/>}
 {tab==="Knowledge"&&<Knowledge edit={canBuild} action={action} busy={busy}/>}
 {tab==="Tools"&&<Tools owner={u.role==="owner"} action={action} busy={busy}/>}
 {tab==="Runs"&&<Runs user={u} agents={agents.data??[]} canRun={canRun} action={action} busy={busy}/>}
 {tab==="Audit"&&<Audit/>}{tab==="Tenants"&&<Tenants action={action} busy={busy}/>}
 {tab==="Settings"&&tenant.data&&<Settings tenant={tenant.data} action={action} busy={busy}/>}
 </main></div></div>;
}
function Agents({agents,edit,action,busy}:{agents:Agent[];edit:boolean;action:Action;busy:boolean}){
 const [choice,setChoice]=useState(""),[steps,setSteps]=useState(initialSteps);
 const item=agents.find(a=>a.id===choice);
 const versions=useData<{id:string;number:number;steps:string[];provider:string}[]>("/agents/"+choice+"/versions",!!item);
 return <div className="stack">{edit&&<Panel title="Create agent"><form onSubmit={formWork(action,"/agents",f=>({name:field(f,"name")}))}><Field name="name" label="Agent name"/><button className="primary" disabled={busy}>Create agent</button></form></Panel>}
 <Panel title="Agents">{agents.map(a=><div className="line row spread" key={a.id}><span>{a.name} · {a.number?"Version "+a.number:"Draft"}</span><button className="small" onClick={()=>{setChoice(a.id);setSteps(a.steps??initialSteps);}}>Open agent</button></div>)}</Panel>
 {item&&<Panel title={item.name}>{(versions.data??[]).map(v=><p className="line" key={v.id}>Version {v.number} · {v.provider} · {v.steps.join(" → ")}</p>)}
 {edit&&<form key={item.id} onSubmit={formWork(action,"/agents/"+item.id+"/versions",f=>({prompt:field(f,"prompt"),steps,provider:field(f,"provider")}),"Version published.")}>
 <label>Prompt<textarea name="prompt" defaultValue={item.prompt??""} required maxLength={1200}/></label><Choice name="provider" label="Model provider" options={[["mock","Deterministic demo"],["ollama","Local Ollama"]]} />
 <p>Workflow steps</p>{steps.map((step,index)=><div className="row" key={index}><select aria-label={"Step "+(index+1)} value={step} onChange={e=>setSteps(steps.map((s,i)=>i===index?e.target.value:s))}>{["retrieve","model","count_words","save_note"].map(s=><option key={s}>{s}</option>)}</select><button type="button" className="secondary" disabled={steps.length===1} onClick={()=>setSteps(steps.filter((_,i)=>i!==index))}>Remove step</button></div>)}
 <button type="button" className="small" disabled={steps.length>=6} onClick={()=>setSteps([...steps,"count_words"])}>Add step</button><button className="primary" disabled={busy}>Publish version</button></form>}</Panel>}</div>;
}
function Knowledge({edit,action,busy}:{edit:boolean;action:Action;busy:boolean}){
 const docs=useData<{id:string;title:string;status:string}[]>("/documents");
 const [body,setBody]=useState(""),[error,setError]=useState("");
 return <div className="stack">{edit&&<Panel title="Index a text document"><form onSubmit={event=>{
  event.preventDefault();const form=event.currentTarget;void action("/documents",{title:field(new FormData(form),"title"),body},"Document indexed.").then(ok=>{if(ok){form.reset();setBody("");}});
 }}><Field name="title" label="Document title"/><label>Text file<input type="file" accept=".txt,.md,text/plain,text/markdown" onChange={async e=>{
 const file=e.currentTarget.files?.[0]; if(!file)return;if(file.size>80000){setError("Choose a smaller text file.");return;}const value=await file.text();if(value.length>20000){setError("Limit 20,000 characters.");return;}setError("");setBody(value);
 }}/></label>{error&&<p role="alert">{error}</p>}<label>Document text<textarea value={body} onChange={e=>setBody(e.target.value)} maxLength={20000} required/></label><button className="primary" disabled={busy}>Index document</button></form></Panel>}
 <Panel title="Indexed knowledge">{docs.data?.length?docs.data.map(d=><div className="row spread line" key={d.id}><span>{d.title} · {d.status}</span>{edit&&<button className="small" disabled={busy} onClick={()=>void action("/documents/"+d.id+"/reindex",{})}>Re-index</button>}</div>):<p>No indexed documents.</p>}</Panel></div>;
}
function Tools({owner,action,busy}:{owner:boolean;action:Action;busy:boolean}){
 const data=useData<Tool[]>("/tools");
 return <Panel title="Tool allowlist">{data.data?.map(t=><div className="row spread line" key={t.name}><div><strong>{t.name}</strong><p>{t.description}</p><span className="badge">Schema {t.schema_version} · {t.approval?"Approval required":"Read-only"}</span></div>{owner?<button className="small" disabled={busy} onClick={()=>void action("/tools/"+t.name,{enabled:!t.enabled})}>{t.enabled?"Disable":"Enable"}</button>:<span>{t.enabled?"Enabled":"Disabled"}</span>}</div>)}</Panel>;
}
function Runs({user,agents,canRun,action,busy}:{user:User;agents:Agent[];canRun:boolean;action:Action;busy:boolean}){
 const [selected,setSelected]=useState("");
 const list=useData<Run[]>("/runs",true,true),record=useData<Run>("/runs/"+selected,!!selected,true);
 const notes=useData<{run_id:string;step:number;body:string}[]>("/notes",canRun,true);
 const run=record.data;
 return <div className="stack">{canRun&&<Panel title="Start a workflow"><form onSubmit={formWork(action,"/runs",f=>({versionId:field(f,"version"),input:field(f,"input"),maxUnits:Number(field(f,"budget")),requestKey:crypto.randomUUID()}),"Run queued.")}><Choice name="version" label="Agent version" options={agents.flatMap(a=>a.version_id?[[a.version_id,a.name+" · v"+a.number]]:[])}/><label>Run input<textarea name="input" maxLength={1200} required/></label><Field name="budget" label="Maximum units" type="number" initial="4096"/><button className="primary" disabled={busy}>Queue run</button></form></Panel>}
 <Panel title="Execution history">{list.data?.length?list.data.map(r=><div key={r.id} className="line row spread"><p>{r.id.slice(0,8)} · {r.state} · {r.used} units</p><button className="small" onClick={()=>setSelected(r.id)}>View trace</button></div>):<p>No runs yet.</p>}</Panel>
 {run&&<Panel title="Run trace"><p className="badge">{run.state}</p><p>{run.used} used · {run.reserved} reserved units</p>{run.error&&<p role="alert">{run.error}</p>}{run.events?.map(e=><p className="line" key={e.id}>{e.kind} · {e.detail}</p>)}
 {run.output&&<pre className="output">{run.output}</pre>}
 {run.approval_preview&&<div><strong>Text to save as a private note</strong><pre className="output">{run.approval_preview}</pre></div>}
 {run.state==="awaiting_approval"&&user.role==="owner"&&run.actor_id!==user.id&&<div className="row"><button className="primary" disabled={busy} onClick={()=>void action("/runs/"+run.id+"/decision",{approved:true})}>Approve action</button><button className="secondary" disabled={busy} onClick={()=>void action("/runs/"+run.id+"/decision",{approved:false})}>Decline</button></div>}
 {["queued","running","awaiting_approval"].includes(run.state)&&(user.role==="owner"||user.id===run.actor_id)&&<button className="secondary" disabled={busy} onClick={()=>void action("/runs/"+run.id+"/cancel",{})}>Cancel run</button>}</Panel>}
 {canRun&&<Panel title="Private notes">{notes.data?.length?notes.data.map(n=><p className="line" key={n.run_id+"_"+n.step}>{n.body}</p>):<p>No approved notes.</p>}</Panel>}</div>;
}
function Audit(){const list=useData<{action:string;created_at:string}[]>("/audit");return <Panel title="Audit history">{list.data?.map((x,i)=><p className="line" key={i}>{x.action} · {new Date(x.created_at).toLocaleString()}</p>)}</Panel>}
function Tenants({action,busy}:{action:Action;busy:boolean}){
 const list=useData<{id:string;name:string;plan:string}[]>("/tenants");
 return <div className="stack"><Panel title="Tenant directory">{list.data?.map(x=><p className="line" key={x.id}>{x.name} · {x.plan}</p>)}</Panel>
 <Panel title="Provision a workspace"><form onSubmit={formWork(action,"/tenants",f=>({name:field(f,"name"),email:field(f,"email"),password:field(f,"password")}))}>
 <Field name="name" label="Workspace name"/><Field name="email" label="Initial owner email" type="email"/><Field name="password" label="Initial owner password" type="password"/><button className="primary" disabled={busy}>Create workspace</button></form></Panel></div>;
}
function Settings({tenant,action,busy}:{tenant:{name:string;quota:number;plan:string};action:Action;busy:boolean}){
 const keys=useData<{id:string;label:string;revoked:boolean}[]>("/keys");
 return <div className="grid"><Panel title="Tenant limits"><form onSubmit={formWork(action,"/tenant",f=>({name:field(f,"name"),quota:Number(field(f,"quota")),plan:field(f,"plan")}))}><Field name="name" label="Workspace name" initial={tenant.name}/><Field name="quota" label="Monthly unit quota" type="number" initial={String(tenant.quota)}/><Choice name="plan" label="Simulated plan" options={[["starter","Starter"],["team","Team"]]}/><button className="primary" disabled={busy}>Save limits</button></form></Panel>
 <Panel title="Run submission keys">{keys.data?.map(k=><div className="row spread line" key={k.id}><p>{k.label} · {k.revoked?"Revoked":"Active"}</p>{!k.revoked&&<button className="small" disabled={busy} onClick={()=>void action("/keys/"+k.id+"/revoke",{})}>Revoke</button>}</div>)}<form onSubmit={formWork(action,"/keys",f=>({label:field(f,"label")}))}><Field name="label" label="Key label"/><button className="small" disabled={busy}>Create key</button></form></Panel></div>;
}
export default function Page(){const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{staleTime:1000}}}));return <QueryClientProvider client={client}><Portal/></QueryClientProvider>;}

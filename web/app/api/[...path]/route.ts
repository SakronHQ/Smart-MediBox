import { createHash, timingSafeEqual } from "node:crypto";
import { open, transaction, State } from "../../../lib/server/store";
import { keys, subscription, unsubscribe } from "../../../lib/server/notifications";
import { check, dose, Failure, id, medicine, object, slot, str } from "../../../lib/server/validation";
import { capture, deviceIssue, Dose } from "../../../lib/planner";

export const runtime="nodejs";
export const dynamic="force-dynamic";
type Context={params:Promise<{path:string[]}>};
const rank={Scheduled:0,Ringing:1,Silenced:2,Missed:3,Taken:4};
function updateEvent(s:State,entry:Dose){
  const current=s.events.find(e=>e.id===entry.id);
  if(!current){s.events.push(entry);return;}
  if(rank[entry.status]>rank[current.status]){current.status=entry.status;current.recorded=entry.recorded;}
}
async function api(req:Request,ctx:Context){
  try{
    const path=(await ctx.params).path;
    const route=path.join("/"),verb=req.method;
    if(path[0]==="device"){
      const token=process.env.MEDIBOX_DEVICE_TOKEN;
      check(token,"Configure the device token on the server",503);
      const hash=(s:string)=>createHash("sha256").update(s).digest();
      check(timingSafeEqual(hash(req.headers.get("authorization")||""),hash("Bearer "+token)),"Invalid device token",401);
    }
    let b:Record<string,unknown>={};
    if(verb!=="GET"){
      const origin=req.headers.get("origin");
      check(!origin||new URL(req.url).origin===origin,"Origin rejected",403);
      if(verb!=="DELETE"){
        check(req.headers.get("content-type")?.split(";")[0]==="application/json","JSON required",415);
        const reader=req.body?.getReader();check(reader);let size=0;const chunks:Uint8Array[]=[];
        for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>4194304){await reader.cancel();throw new Failure(413,"Request too large");}chunks.push(part.value);}
        let parsed;try{parsed=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{throw new Failure(400,"Invalid JSON");}b=object(parsed);
      }
    }
    const result=transaction(s=>{
      const schedules=()=>s.medicines.flatMap(m=>m.slots.map(t=>({...t,medicine:m.id})));
      if(route==="notifications/config"&&verb==="GET")return {publicKey:keys(open()).publicKey};
      if(route==="notifications/subscribe"&&verb==="POST"){
        const sub=subscription(b);
        open().prepare("INSERT INTO subscriptions VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET data=excluded.data").run(sub.endpoint,JSON.stringify(sub),Date.now());
        return {subscribed:true};
      }
      if(route==="notifications/unsubscribe"&&verb==="POST"){unsubscribe(open(),str(b.endpoint,4096));return {subscribed:false};}
      if(verb==="GET"&&route==="health")return {ok:true};
      if(verb==="GET"&&route==="planner")return {medicines:s.medicines,events:s.events,checked:s.checked,lastSeen:s.lastSeen,version:s.version,appliedVersion:s.appliedVersion};
      if(verb==="GET"&&route==="medicines")return s.medicines;
      if(verb==="GET"&&route==="schedules")return schedules();
      if(verb==="POST"&&route==="planner/import"){
        const digest=createHash("sha256").update(JSON.stringify(b)).digest("hex");
        if(s.imports.includes(digest))return {imported:true};
        check(Array.isArray(b.medicines)&&Array.isArray(b.events)&&Number.isSafeInteger(b.checked)&&Number(b.checked)>0&&Number(b.checked)<=Date.now()+60000);
        const legacy={medicines:b.medicines.map(medicine),events:b.events.map(dose),checked:Number(b.checked)};
        capture(legacy,Date.now());
        for(const m of legacy.medicines){const prior=s.medicines.find(x=>x.id===m.id);if(!prior)s.medicines.push(m);else check(prior.updated===m.updated,"Existing medicine conflicts with legacy import",409);}
        for(const e of legacy.events)updateEvent(s,e);
        s.imports.push(digest);s.version++;return {imported:true};
      }
      if((verb==="POST"&&route==="medicines")||(verb==="PUT"&&path.length===2&&path[0]==="medicines")){
        const m=medicine(b);const idx=s.medicines.findIndex(v=>v.id===m.id);
        if(verb==="POST"){if(idx>=0){check(JSON.stringify(s.medicines[idx])===JSON.stringify(m),"Medicine ID already exists",409);return s.medicines[idx];}s.medicines.push(m);}
        else {check(path[1]===m.id);check(idx>=0,"Medicine missing",404);const current=s.medicines[idx];check(req.headers.get("if-match")===current.updated,"Medicine changed; refresh and retry",409);check(m.updated!==current.updated,"Supply a new revision",409);s.medicines[idx]=m;}
        s.version++;return m;
      }
      if(verb==="DELETE"&&path.length===2&&path[0]==="medicines"){
        const m=s.medicines.find(v=>v.id===path[1]);if(m){check(req.headers.get("if-match")===m.updated,"Medicine changed; refresh and retry",409);s.medicines=s.medicines.filter(v=>v!==m);s.version++;}return {deleted:true};
      }
      if(verb==="POST"&&route==="schedules"){
        const m=s.medicines.find(v=>v.id===id(b.medicine));check(m,"Medicine missing",404);const t=slot(b);
        const prior=m.slots.find(x=>x.id===t.id);if(prior){check(JSON.stringify(prior)===JSON.stringify(t),"Schedule ID already exists",409);return prior;}
        const updated=medicine({...m,slots:[...m.slots,t],updated:new Date(Math.max(Date.now(),Date.parse(m.updated)+1)).toISOString()});Object.assign(m,updated);s.version++;return t;
      }
      if(verb==="POST"&&route==="events"){
        const e=s.events.find(v=>v.id===b.id);check(e,"Reminder missing",404);check(b.status==="Taken"||b.status==="Missed");check(e.status===b.status||rank[b.status]>rank[e.status],"Reminder already recorded",409);
        updateEvent(s,{...e,status:b.status,recorded:new Date().toISOString()});return e;
      }
      if(verb==="GET"&&route==="events")return s.events;
      if(verb==="GET"&&route==="device/config")return {timezone:"Asia/Dhaka",scheduleVersion:s.version,heartbeatSeconds:30};
      if(verb==="POST"&&route==="device/heartbeat"){s.lastSeen=new Date().toISOString();return {lastSeen:s.lastSeen};}
      if(verb==="POST"&&route==="device/exchange"){
        check(Number.isInteger(b.version)&&Array.isArray(b.events)&&b.events.length<=8);
        const events=b.events.map(dose);
        const ack=events.map(e=>{
          updateEvent(s,e);
          const stored=s.events.find(row=>row.id===e.id)!;
          return {id:e.id,status:stored.status,recorded:stored.recorded};
        });
        s.lastSeen=new Date().toISOString();
        s.appliedVersion=Number(b.version);
        const rows=s.medicines.filter(m=>m.enabled).flatMap(m=>m.slots.map(t=>({
          medicine:m.id,slot:t.id,name:m.name,dose:m.dosage,meal:m.meal,session:t.session,
          minute:Number(t.time.slice(0,2))*60+Number(t.time.slice(3)),days:t.days.reduce((mask,d)=>mask|(1<<d),0),
          start:Number(m.start.replaceAll("-","")),end:Number(m.end.replaceAll("-",""))
        })));
        const issue=deviceIssue(s.medicines);
        return {ack,version:s.version,issue,...(!issue && b.version!==s.version?{rows}:{})};
      }
      if(verb==="POST"&&route==="device/sync")return {version:s.version,medicines:s.medicines,confirmations:s.events.filter(e=>e.status==="Taken")};
      if(verb==="POST"&&route==="device/events"){
        check(Array.isArray(b.events)&&b.events.length<=128);const events=b.events.map(dose);for(const e of events)updateEvent(s,e);return {acknowledged:events.map(e=>e.id)};
      }
      throw new Failure(404,"Unknown endpoint");
    });
    return Response.json(result,{headers:{"Cache-Control":"no-store"}});
  }catch(e){return Response.json({error:e instanceof Failure?e.message:"Persistent storage unavailable"},{status:e instanceof Failure?e.code:503,headers:{"Cache-Control":"no-store"}});}
}
export {api as GET,api as POST,api as PUT,api as DELETE};

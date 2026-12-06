import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import * as webpush from "web-push";
import type { State } from "./store";
import { check, object, str } from "./validation";

export function initNotifications(db:DatabaseSync){
  db.exec(`CREATE TABLE IF NOT EXISTS push_keys(id INTEGER PRIMARY KEY, public TEXT NOT NULL, private TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS subscriptions(endpoint TEXT PRIMARY KEY, data TEXT NOT NULL, since INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS deliveries(endpoint TEXT, tag TEXT, payload TEXT, expires INTEGER, retry INTEGER DEFAULT 0, PRIMARY KEY(endpoint,tag));`);
}
export function keys(db:DatabaseSync){
  let row=db.prepare("SELECT public,private FROM push_keys WHERE id=1").get();
  if(!row){const pair=webpush.generateVAPIDKeys();db.prepare("INSERT OR IGNORE INTO push_keys VALUES(1,?,?)").run(pair.publicKey,pair.privateKey);row=db.prepare("SELECT public,private FROM push_keys WHERE id=1").get()!;}
  return {publicKey:String(row.public),privateKey:String(row.private)};
}
export function subscription(value:unknown){
  const x=object(value),k=object(x.keys);const endpoint=str(x.endpoint,4096);
  check(URL.canParse(endpoint),"Invalid push URL");const url=new URL(endpoint);
  check(url.protocol==="https:"&&!url.username&&!url.password&&!url.port&&(
    url.hostname==="fcm.googleapis.com"||url.hostname==="updates.push.services.mozilla.com"||url.hostname.endsWith(".push.services.mozilla.com")||
    url.hostname==="web.push.apple.com"||url.hostname.endsWith(".push.apple.com")||url.hostname.endsWith(".notify.windows.com")),"Unsupported push service");
  const auth=str(k.auth,32),p256dh=str(k.p256dh,90);
  check(/^[\w-]{22}={0,2}$/.test(auth)&&/^[\w-]{87}=?$/.test(p256dh)&&Buffer.from(p256dh,"base64url")[0]===4,"Invalid subscription keys");
  return {endpoint,keys:{auth,p256dh}};
}
export function unsubscribe(db:DatabaseSync,endpoint:string){
  db.prepare("DELETE FROM deliveries WHERE endpoint=?").run(endpoint);
  db.prepare("DELETE FROM subscriptions WHERE endpoint=?").run(endpoint);
}
export function enqueueChanges(db:DatabaseSync,before:State,after:State,now:number){
  const enqueue=(key:string,title:string,body:string,path:string,when:number,ttl:number)=>{
    if(when+ttl<=now)return;
    const tag=createHash("sha256").update(key).digest("hex").slice(0,32);
    const payload=JSON.stringify({title,body,path,tag});
    db.prepare("INSERT OR IGNORE INTO deliveries(endpoint,tag,payload,expires) SELECT endpoint,?,?,? FROM subscriptions WHERE since<=?").run(tag,payload,when+ttl,when);
  };
  const previous=new Map(before.events.map(e=>[e.id,e.status]));
  for(const e of after.events){
    if(previous.get(e.id)===e.status)continue;
    if(e.status==="Scheduled"||e.status==="Ringing"){
      enqueue("due/"+e.id,"Medicine reminder",e.name+" · "+e.dosage,"/schedule",Date.parse(e.at),5*60000);
    }else if(e.status==="Taken"||e.status==="Missed"){
      enqueue(e.status+"/"+e.id,e.status==="Taken"?"Dose marked taken":"Missed reminder",e.name,"/history",now,3600000);
    }
  }
  if(before.version!==after.version)enqueue("schedule/"+after.version,"Schedule updated","Your medicine schedule has changed.","/schedule",now,3600000);
  if(after.lastSeen){
    const offlineAt=Date.parse(after.lastSeen)+90000;
    if(before.checked<offlineAt && now>=offlineAt)enqueue("offline/"+after.lastSeen,"Medicine box offline","The box stopped sending heartbeats.","/",offlineAt,15*60000);
  }
}
export async function deliver(db:DatabaseSync,send=webpush.sendNotification){
  const now=Date.now();
  db.prepare("DELETE FROM deliveries WHERE expires<=?").run(now);
  const jobs=db.prepare("SELECT d.*,s.data FROM deliveries d JOIN subscriptions s USING(endpoint) WHERE retry<=? LIMIT 12").all(now);
  if(!jobs.length)return;
  const vapid=keys(db);
  for(const j of jobs){
    const endpoint=String(j.endpoint),tag=String(j.tag);
    if(!db.prepare("UPDATE deliveries SET retry=? WHERE endpoint=? AND tag=? AND retry<=?").run(Date.now()+60000,endpoint,tag,Date.now()).changes)continue;
    try{
      await send(JSON.parse(String(j.data)),String(j.payload),{TTL:Math.max(1,Math.floor((Number(j.expires)-Date.now())/1000)),timeout:8000,topic:tag,vapidDetails:{...vapid,subject:process.env.MEDIBOX_VAPID_SUBJECT||"mailto:admin@localhost"}});
      // Retain the receipt until expiry so a later Ringing event cannot replay the due reminder.
      db.prepare("UPDATE deliveries SET retry=expires WHERE endpoint=? AND tag=?").run(endpoint,tag);
    }catch(e){const status=(e as {statusCode?:number}).statusCode;if(status===404||status===410)unsubscribe(db,endpoint);else console.warn("Web Push deferred",status??"connection failed");}
  }
}

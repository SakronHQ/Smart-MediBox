import type { Book } from "./planner";
async function api(path:string,method="GET",body?:unknown,revision?:string){
  const res=await fetch("/api/"+path,{method,cache:"no-store",headers:{...(body?{"Content-Type":"application/json"}:{}),...(revision?{"If-Match":revision}:{})},body:body?JSON.stringify(body):undefined});
  const data=await res.json();if(!res.ok)throw Error(data.error||"Unable to reach the planner.");return data;
}
async function importLegacy(){
  if(typeof indexedDB==="undefined")return;
  const old=await new Promise<Book|undefined>((resolve,reject)=>{
    const open=indexedDB.open("medibox-planner",1);
    open.onupgradeneeded=()=>open.result.createObjectStore("planner");
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{const db=open.result;const tx=db.transaction("planner");const get=tx.objectStore("planner").get("book");tx.oncomplete=()=>{db.close();resolve(get.result);};tx.onabort=()=>{db.close();reject(tx.error);};};
  });
  if(old && (old.medicines.length||old.events.length)) await api("planner/import","POST",old);
}
let migration:Promise<void>|undefined;
export async function transact(change?:(book:Book)=>void):Promise<Book>{
  migration??=importLegacy().catch(e=>{migration=undefined;throw e;});await migration;
  const before:Book=await api("planner");
  if(!change)return before;
  const after=structuredClone(before);change(after);
  // Each UI action changes one medicine or confirms one occurrence.
  for(const m of after.medicines){
    const old=before.medicines.find(v=>v.id===m.id);
    if(!old)await api("medicines","POST",m);
    else if(JSON.stringify(old)!==JSON.stringify(m))await api("medicines/"+m.id,"PUT",m,old.updated);
  }
  for(const m of before.medicines)if(!after.medicines.some(v=>v.id===m.id))await api("medicines/"+m.id,"DELETE",undefined,m.updated);
  for(const e of after.events){const old=before.events.find(v=>v.id===e.id);if(old&&old.status!==e.status)await api("events","POST",{id:e.id,status:e.status});}
  return api("planner");
}

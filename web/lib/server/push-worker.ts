import { open, transaction } from "./store";
import { deliver } from "./notifications";
const processState=globalThis as typeof globalThis & {mediboxPushTimer?:NodeJS.Timeout};
export function startNotifications(){
  if(processState.mediboxPushTimer)return;
  let active=false;
  processState.mediboxPushTimer=setInterval(async()=>{
    if(active)return;active=true;
    try{const db=open();if(db.prepare("SELECT 1 FROM subscriptions LIMIT 1").get()){transaction(()=>null);await deliver(db);}}
    catch{console.warn("MEDIBOX notification worker could not complete its cycle");}
    finally{active=false;}
  },10000);processState.mediboxPushTimer.unref();
}

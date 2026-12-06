"use client";
import {useEffect,useState} from "react";
import {Bell} from "lucide-react";
async function request(path:string,body?:unknown){
  const res=await fetch("/api/notifications/"+path,{method:body?"POST":"GET",cache:"no-store",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
  if(!res.ok)throw Error("Could not update notification settings. Try again.");return res.json();
}
export function PushControl(){
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(true),[message,setMessage]=useState(""),[supported,setSupported]=useState(false);
  useEffect(()=>{let live=true;
    (async()=>{
      if(!window.isSecureContext||!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window)){
        if(live)setMessage("Web Push is unavailable in this browser.");return;
      }
      if(live)setSupported(true);
      const reg=await navigator.serviceWorker.getRegistration("/");
      const sub=await reg?.pushManager.getSubscription();
      if(sub){await request("subscribe",sub.toJSON());if(live)setEnabled(true);}
      else if(Notification.permission==="denied"&&live)setMessage("Allow notifications in your browser’s site settings.");
    })().catch(()=>{if(live)setMessage("Could not read notification settings.");}).finally(()=>{if(live)setBusy(false);});
    return ()=>{live=false;};
  },[]);
  async function toggle(){
    if(busy)return;setBusy(true);setMessage("");
    try{
      if(!enabled && await Notification.requestPermission()!=="granted"){setMessage("Allow notifications in your browser’s site settings.");return;}
      await navigator.serviceWorker.register("/service-worker.js");
      const reg=await navigator.serviceWorker.ready;
      let sub=await reg.pushManager.getSubscription();
      if(enabled){
        if(sub){await request("unsubscribe",{endpoint:sub.endpoint});await sub.unsubscribe();}
        setEnabled(false);return;
      }
      const config=await request("config");
      const raw=atob(config.publicKey.replace(/-/g,"+").replace(/_/g,"/"));
      const key=Uint8Array.from(raw,c=>c.charCodeAt(0));
      sub??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      await request("subscribe",sub.toJSON());setEnabled(true);
    }catch(e){setMessage(e instanceof Error?e.message:"Notification setup failed.");}finally{setBusy(false);}
  }
  return <section className="panel" style={{marginTop:16}}><h2><Bell size={17} aria-hidden="true" style={{display:"inline"}}/> Browser notifications</h2>
    <p className="aside-copy">Receive reminders and box updates on this browser.</p>
    <button disabled={!supported||busy} onClick={toggle}>{enabled?"Turn off notifications":"Enable notifications"}</button>
    {message&&<p role="status" className="aside-copy">{message}</p>}</section>;
}

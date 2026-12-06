self.addEventListener("push",event=>{
  if(!event.data)return;
  const message=event.data.json();
  const path=["/","/schedule","/history"].includes(message.path)?message.path:"/";
  event.waitUntil(self.registration.showNotification(message.title,{body:message.body,tag:message.tag,data:{path}}));
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  const target=new URL(event.notification.data?.path||"/",self.location.origin);
  if(target.origin!==self.location.origin)return;
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const existing=windows.find(w=>w.url===target.href);
    if(existing)return existing.focus();
    return self.clients.openWindow(target.href);
  })());
});

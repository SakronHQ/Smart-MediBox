// TLS ingress for the box. Browser routes stay on the loopback Next.js server.
import https from "node:https";
import http from "node:http";
import { readFileSync } from "node:fs";
const host=process.env.MEDIBOX_LAN_IP;
if(!host) throw Error("Set MEDIBOX_LAN_IP to this computer's LAN address.");
const tls={key:readFileSync(".device-tls/key.pem"),cert:readFileSync(".device-tls/cert.pem")};
https.createServer(tls,(req,res)=>{
  if(req.method!=="POST"||req.url!=="/api/device/exchange"){res.writeHead(404).end();return;}
  const upstream=http.request({hostname:"127.0.0.1",port:3000,method:"POST",path:req.url,
    headers:{authorization:req.headers.authorization||"","content-type":"application/json"}},response=>{
    res.writeHead(response.statusCode,{"content-type":"application/json","cache-control":"no-store"});
    response.pipe(res);
  });
  upstream.on("error",()=>res.writeHead(503).end());req.on("aborted",()=>upstream.destroy());req.pipe(upstream);
}).listen(3443,host,()=>console.log("Device HTTPS listening on "+host+":3443"));

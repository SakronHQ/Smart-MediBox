"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CalendarDays, History, LayoutDashboard, Pill, PillBottle, HardDrive } from "lucide-react";
import { Book } from "../lib/planner";
import { transact } from "../lib/storage";
type State = {book:Book; now:number; save:(change:(book:Book)=>void)=>Promise<void>};
const Context=createContext<State|null>(null);
export function useBook(){const value=useContext(Context); if(!value) throw Error("Planner unavailable"); return value;}
const links=[{href:"/",label:"Overview",icon:LayoutDashboard},{href:"/medicines",label:"Medicines",icon:PillBottle},{href:"/schedule",label:"Schedule",icon:CalendarDays},{href:"/history",label:"History",icon:History}];
export function Workspace({children}:{children:React.ReactNode}){
  const path=usePathname();
  const [book,setBook]=useState<Book|null>(null);
  const [now,setNow]=useState(0);
  const [error,setError]=useState("");
  const channel=useRef<BroadcastChannel|null>(null);
  const refresh=useCallback(async()=>{
    try{setBook(await transact()); setNow(Date.now()); setError("");}
    catch(e){setError(e instanceof Error?e.message:"Could not load the local server. Retry when it is available.");}
  },[]);
  useEffect(()=>{
    void refresh();
    if ("BroadcastChannel" in window) {channel.current=new BroadcastChannel("medibox-changes"); channel.current.onmessage=refresh;}
    let minute=Math.floor(Date.now()/60000);
    const timer=setInterval(()=>{const n=Date.now();setNow(n);if(Math.floor(n/60000)!==minute){minute=Math.floor(n/60000);void refresh();}},1000);
    window.addEventListener("focus",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);channel.current?.close();};
  },[refresh]);
  const save=async(change:(book:Book)=>void)=>{setBook(await transact(change));setNow(Date.now());channel.current?.postMessage("saved");};
  return <><a className="skip" href="#main">Skip to content</a><header className="top"><div className="bar">
    <Link className="brand" href="/" aria-label="Medibox overview"><span><Pill size={22}/></span>Medibox</Link>
    <nav aria-label="Main navigation">{links.map(({href,label,icon:Icon})=>{const current=href==="/" ? path==="/" || path==="/dashboard" : path.startsWith(href);return <Link key={href} href={href} aria-current={current?"page":undefined}><Icon size={16}/>{label}</Link>;})}</nav>
    <span className="local"><HardDrive size={15}/> Local workspace</span>
  </div></header><main id="main">{error ? <div className="panel" role="alert">{error} <button onClick={refresh}>Retry</button></div> : book ? <Context.Provider value={{book,now,save}}>{children}</Context.Provider> : <p className="muted" role="status">Opening your planner…</p>}</main></>;
}

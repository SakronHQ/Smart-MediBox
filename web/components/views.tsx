"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, CalendarDays, Check, CircleCheck, CircleDashed, Clock3, History as HistoryIcon, ListChecks, Pencil, Pill, Plus, Radio, Sunrise, Timer, Trash2 } from "lucide-react";
import { daily, dateText, dayKey, deviceIssue, Dose, shift, Status, timeText, upcoming } from "../lib/planner";
import { useBook } from "./workspace";
import { PushControl } from "./push-control";

function Add(){return <Link href="/medicines/new" className="primary"><Plus size={17}/> Add medicine</Link>;}
function Empty({icon:Icon=CalendarDays,title,children}:{icon?:typeof CalendarDays;title:string;children?:React.ReactNode}){
  return <div className="empty"><span className="empty-icon"><Icon size={23}/></span><h3>{title}</h3>{children && <p>{children}</p>}</div>;
}
function Badge({status}:{status:Status}){return <span className={"badge "+status.toLowerCase()}>{status}</span>;}
function DoseList({items,controls=false}:{items:Dose[];controls?:boolean}){
  const {save,now}=useBook();const [error,setError]=useState("");
  async function record(d:Dose,status:"Taken"|"Missed"){
    try{setError("");await save(book=>{const entry=book.events.find(e=>e.id===d.id); if(!entry || entry.status==="Taken" || entry.status===status)throw Error("This reminder has already changed. Check its current status.");entry.status=status;entry.recorded=new Date().toISOString();});}
    catch(e){setError(e instanceof Error?e.message:"Could not save this record.");}
  }
  return <>{error && <p role="alert" className="error">{error}</p>}<ul className="dose-list">{items.map(d=><li key={d.id}>
    <div className="dose-time">{timeText(d.at)}<small>{d.session}</small></div><div className="dose-name"><strong>{d.name}</strong><small>{d.dosage}{d.meal!=="Not specified" && " · "+d.meal}</small></div>
    <div className="dose-actions"><Badge status={d.status}/>{controls && Date.parse(d.at)<=now && d.status!=="Taken" && <><button title={"Mark "+d.name+" taken"} onClick={()=>record(d,"Taken")}><Check size={14}/> Taken</button>{d.status!=="Missed" && <button onClick={()=>record(d,"Missed")}>Mark missed</button>}</>}</div>
  </li>)}</ul></>;
}
function Dial({now}:{now:number}){
  const local=new Date(now+21600000);const minutes=local.getUTCMinutes();
  return <div className="dial" aria-hidden="true">{Array.from({length:12},(_,i)=><i key={i} style={{transform:"rotate("+i*30+"deg)"}}/>)}<b className="hour" style={{transform:"rotate("+((local.getUTCHours()%12)*30+minutes/2)+"deg)"}}/><b className="minute" style={{transform:"rotate("+minutes*6+"deg)"}}/><span/></div>;
}
function countdown(at:string,now:number){const mins=Math.ceil((Date.parse(at)-now)/60000);if(mins<60)return "In "+mins+" min";if(mins<1440)return "In "+Math.floor(mins/60)+" hr "+mins%60+" min";return dateText(dayKey(Date.parse(at)));}
export function Overview(){
  const {book,now}=useBook();const today=dayKey(now);
  const items=daily(book,today,now);const next=upcoming(book,now);
  const recent=book.events.filter(x=>x.recorded).sort((a,b)=>b.recorded!.localeCompare(a.recorded!)).slice(0,3);
  const metrics=[{name:"Medicines",value:book.medicines.length,icon:Pill},{name:"Today's reminders",value:items.length,icon:Clock3},{name:"Taken today",value:items.filter(d=>d.status==="Taken").length,icon:CircleCheck},{name:"Missed today",value:items.filter(d=>d.status==="Missed").length,icon:CircleDashed}];
  return <><div className="eyebrow"><CalendarDays size={14}/>{dateText(today,true)}</div><div className="page-heading"><h1>Daily overview</h1><Add/></div>
    <section className="next-panel"><div className="next-info"><div className="overline"><Timer size={16}/> Next reminder</div><h2>{next?next.name:"No upcoming reminders"}</h2>
      {next ? <p>{next.dosage} · {timeText(next.at)} · {countdown(next.at,now)}</p> : <p>Add your first reminder time to start your schedule.</p>}</div>
      <div className="clock"><Dial now={now}/><span><strong>{timeText(new Date(now).toISOString())}</strong><small>Dhaka time</small></span></div></section>
    <dl className="metrics">{metrics.map(({name,value,icon:Icon})=><div key={name}><dt><Icon size={16}/>{name}</dt><dd>{value}</dd></div>)}</dl>
    <div className="overview-grid"><section className="panel"><div className="section-head"><h2>Today’s schedule</h2><Link href="/schedule">View schedule <ArrowRight size={15}/></Link></div>
      {items.length?<DoseList items={items} controls/>:<Empty icon={Sunrise} title="Your day is clear">Reminders scheduled for today will appear here.</Empty>}</section>
    <aside><section className="panel"><div className="section-head"><h2>Recent activity</h2><HistoryIcon size={18}/></div>
      {recent.length?<ul className="activity">{recent.map(d=><li key={d.id}><Badge status={d.status}/><div><strong>{d.name}</strong><small>{dateText(dayKey(Date.parse(d.recorded!)))} · {timeText(d.recorded!)}</small></div></li>)}</ul>:<p className="aside-copy">Your recorded doses will appear here.</p>}<Link className="text-link" href="/history">Open history <ArrowRight size={14}/></Link></section>
      <div className="device"><Radio size={18}/><div><strong>Medicine box</strong><small>{book.lastSeen ? (now-Date.parse(book.lastSeen)<90000?"Online":"Offline")+" · Last seen "+timeText(book.lastSeen) : "No heartbeat received"}</small>{book.lastSeen && <small>{book.appliedVersion===book.version?"Schedule synced":"Schedule update pending"}</small>}{deviceIssue(book.medicines) && <small className="error">{deviceIssue(book.medicines)}</small>}</div></div><PushControl/></aside></div></>;
}
export function Medicines(){
  const {book,save}=useBook();const [error,setError]=useState("");const [deleting,setDeleting]=useState("");
  async function change(id:string,remove:boolean){
    try{setError("");await save(b=>{const m=b.medicines.find(v=>v.id===id);if(!m)throw Error("Medicine no longer exists.");if(remove)b.medicines=b.medicines.filter(v=>v.id!==id);else {m.enabled=!m.enabled;m.updated=new Date().toISOString();}});setDeleting("");}catch(e){setError(e instanceof Error?e.message:"Could not save.");}
  }
  return <><div className="eyebrow"><Pill size={15}/> Medicine cabinet</div><div className="page-heading"><h1>Medicines</h1><Add/></div><section className="panel"><div className="section-head"><h2>Your medicines</h2><span className="muted">{book.medicines.length} total</span></div>
    {error&&<p role="alert" className="error">{error}</p>}{!book.medicines.length?<Empty icon={Pill} title="No medicines yet">Use Add medicine to enter a name, dosage and reminder time.</Empty>:
    <ul className="medicine-list">{book.medicines.map(m=><li key={m.id}><div className="medicine-summary"><span className="med-icon"><Pill size={20}/></span><div><h3>{m.name}</h3><small>{m.dosage} · {m.meal}</small><p>{m.slots.map(s=>s.time+" "+s.session).join(" · ")}</p></div></div>
    <div className="actions"><button aria-label={(m.enabled?"Pause ":"Enable ")+m.name} onClick={()=>change(m.id,false)}>{m.enabled?"Pause":"Enable"}</button><span className="badge">{m.enabled?"Active":"Paused"}</span><Link className="icon-btn" aria-label={"Edit "+m.name} href={"/medicines/"+m.id+"/edit"}><Pencil size={16}/></Link>
    <button aria-label={"Delete "+m.name} onClick={()=>setDeleting(m.id)}><Trash2 size={15}/></button></div>{deleting===m.id && <div className="confirm" role="group" aria-label="Confirm deletion">Delete {m.name} and its future reminders?<button onClick={()=>setDeleting("")}>Cancel</button><button className="danger" onClick={()=>change(m.id,true)}>Delete medicine</button></div>}</li>)}</ul>}</section></>;
}
export function Schedule(){
  const {book,now}=useBook();const today=dayKey(now);const [selected,setDay]=useState("");const day=selected||today;
  const rows=daily(book,day,now);
  return <><div className="eyebrow"><CalendarDays size={15}/> Asia / Dhaka</div><div className="page-heading"><h1>Schedule</h1><Add/></div><section className="panel"><div className="section-head"><h2>{dateText(day,true)}</h2><label className="compact">Day<input type="date" value={day} onChange={e=>setDay(e.target.value)}/></label></div><div className="daystrip">{[-3,-2,-1,0,1,2,3].map(offset=>{const key=shift(today,offset);return <button key={key} aria-pressed={key===day} onClick={()=>setDay(key)}><small>{offset===0?"Today":dateText(key).split(",")[0]}</small>{Number(key.slice(8))}</button>;})}</div>
    {rows.length?<DoseList items={rows} controls/>:<Empty title="No reminders for this day">Your enabled schedules determine which doses appear here.</Empty>}</section></>;
}
export function Log(){
  const {book}=useBook();const [start,setStart]=useState("");const [end,setEnd]=useState("");const [status,setStatus]=useState("");
  const rows=book.events.filter(d=>{const day=dayKey(Date.parse(d.at));return (!start||day>=start)&&(!end||day<=end)&&(!status||status===d.status);}).sort((a,b)=>b.at.localeCompare(a.at));
  const groups=new Map<string,Dose[]>();for(const row of rows){const day=dayKey(Date.parse(row.at));if(!groups.has(day))groups.set(day,[]);groups.get(day)!.push(row);}
  return <><div className="eyebrow"><ListChecks size={15}/> Dose records</div><div className="page-heading"><h1>History</h1></div><section className="panel"><div className="filters"><label>From<input type="date" max={end||undefined} value={start} onChange={e=>setStart(e.target.value)}/></label><label>Through<input type="date" min={start||undefined} value={end} onChange={e=>setEnd(e.target.value)}/></label><label>Status<select value={status} onChange={e=>setStatus(e.target.value)}>{["","Scheduled","Ringing","Silenced","Taken","Missed"].map(v=><option value={v} key={v}>{v||"All statuses"}</option>)}</select></label><button onClick={()=>{setStart("");setEnd("");setStatus("");}}>Reset filters</button></div>
    {groups.size?Array.from(groups,([day,items])=><section key={day}><h3 className="day-head">{dateText(day,true)}</h3><DoseList items={items} controls/></section>):<Empty icon={HistoryIcon} title="No matching records">Scheduled doses and your confirmations appear here once a reminder is due.</Empty>}</section></>;
}

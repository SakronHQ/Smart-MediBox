"use client";
import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { blankSlot, dayKey, meals, Medicine, sessions, Slot, validate } from "../lib/planner";
import { useBook } from "./workspace";
export function Editor({id}:{id?:string}) {
  const {book,now}=useBook();
  const original=book.medicines.find(m=>m.id===id);
  if (id && !original) return <section className="panel"><h1>Medicine unavailable</h1><Link href="/medicines">Back to medicines</Link></section>;
  return <Form key={id ?? "new"} original={original} today={dayKey(now)}/>;
}
function Form({original,today}:{original?:Medicine;today:string}){
  const {save}=useBook(); const router=useRouter();
  const [openedVersion]=useState(original?.updated);
  const [m,set]=useState<Medicine>(()=>original ?? {id:crypto.randomUUID(),name:"",dosage:"",meal:"Not specified",notes:"",enabled:true,start:today,end:"",updated:"",slots:[blankSlot()]});
  const [error,setError]=useState(""); const [busy,setBusy]=useState(false);
  const field=<K extends keyof Medicine>(key:K,value:Medicine[K])=>set(prev=>({...prev,[key]:value}));
  const slot=(id:string,patch:Partial<Slot>)=>set(prev=>({...prev,slots:prev.slots.map(s=>s.id===id?{...s,...patch}:s)}));
  async function submit(e:FormEvent){
    e.preventDefault(); if(busy)return; setBusy(true);setError("");
    try {
      const medicine={...m,name:m.name.trim(),dosage:m.dosage.trim(),notes:m.notes.trim(),updated:new Date().toISOString()}; validate(medicine);
      await save(b=>{
        if(original && b.medicines.find(v=>v.id===m.id)?.updated!==openedVersion) throw Error("This medicine changed in another window. Reopen it before saving.");
        b.medicines=original?b.medicines.map(v=>v.id===m.id?medicine:v):[...b.medicines,medicine];
      }); router.push("/medicines");
    }catch(e){setError(e instanceof Error?e.message:"Unable to save.");setBusy(false);}
  }
  return <><Link className="back" href="/medicines"><ArrowLeft size={15}/> Medicines</Link><h1>{original?"Edit medicine":"Add medicine"}</h1>
    <form className="panel editor" onSubmit={submit}><fieldset><legend>Medicine details</legend><div className="fields">
      <label>Medicine name<input required maxLength={100} value={m.name} onChange={e=>field("name",e.target.value)}/></label>
      <label>Dosage<input required maxLength={80} value={m.dosage} onChange={e=>field("dosage",e.target.value)}/></label>
      <label>Meal timing<select value={m.meal} onChange={e=>field("meal",e.target.value as Medicine["meal"])}>{meals.map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Start date<input required type="date" value={m.start} onChange={e=>field("start",e.target.value)}/></label>
      <label>End date (optional)<input type="date" min={m.start} value={m.end} onChange={e=>field("end",e.target.value)}/></label>
      <label>Notes (optional)<textarea maxLength={500} rows={2} value={m.notes} onChange={e=>field("notes",e.target.value)}/></label>
    </div></fieldset>
    <fieldset><legend>Reminder times</legend>{m.slots.map((s,i)=><fieldset className="slot" key={s.id}><legend>Reminder {i+1}</legend><div className="fields">
      <label>Session<select value={s.session} onChange={e=>slot(s.id,{session:e.target.value as Slot["session"]})}>{sessions.map(v=><option key={v}>{v}</option>)}</select></label>
      <label>Time in Dhaka<input required type="time" value={s.time} onChange={e=>slot(s.id,{time:e.target.value})}/></label></div>
      <div className="weekday" role="group" aria-label="Repeat on days">{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map((day,d)=><button type="button" key={day} aria-pressed={s.days.includes(d)} onClick={()=>slot(s.id,{days:s.days.includes(d)?s.days.filter(v=>v!==d):[...s.days,d]})}>{day}</button>)}</div>
      {m.slots.length>1 && <button type="button" className="link" onClick={()=>field("slots",m.slots.filter(v=>v.id!==s.id))}><Trash2 size={15}/> Remove time</button>}</fieldset>)}
      <button type="button" onClick={()=>field("slots",[...m.slots,blankSlot()])}><Plus size={15}/> Add reminder time</button></fieldset>
    {error && <p role="alert" className="error">{error}</p>}<div className="actions"><button disabled={busy} className="primary">{busy?"Saving…":"Save medicine"}</button><Link href="/medicines">Cancel</Link></div></form></>;
}

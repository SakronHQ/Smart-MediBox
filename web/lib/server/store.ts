import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { Book, capture } from "../planner";
import { enqueueChanges, initNotifications } from "./notifications";

export type State = Book & { version:number; lastSeen:string|null; imports:string[]; appliedVersion?:number };
let db: DatabaseSync | undefined;
export function open(){
  if(db) return db;
  if(process.env.VERCEL && !process.env.MEDIBOX_DATA_DIR) throw Error("Persistent volume required");
  const dir=resolve(process.env.MEDIBOX_DATA_DIR || "data");
  mkdirSync(dir,{recursive:true});
  const conn=new DatabaseSync(resolve(dir,"medibox.sqlite"));
  try {conn.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS planner (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");}
  catch(error){conn.close();throw error;}
  initNotifications(conn);
  return db=conn;
}
export function transaction<T>(work:(s:State)=>T):T {
  const conn=open();conn.exec("BEGIN IMMEDIATE");
  try{
    const row=conn.prepare("SELECT value FROM planner WHERE id=1").get();
    const state:State=row?JSON.parse(String(row.value)):{medicines:[],events:[],checked:Date.now(),version:0,lastSeen:null,imports:[]};
    const tracking=conn.prepare("SELECT 1 FROM subscriptions LIMIT 1").get();
    const before=tracking?structuredClone(state):null;
    capture(state,Date.now());
    const result=work(state);
    if(before)enqueueChanges(conn,before,state,Date.now());
    conn.prepare("INSERT OR REPLACE INTO planner(id,value) VALUES(1,?)").run(JSON.stringify(state));
    conn.exec("COMMIT");return result;
  }catch(error){conn.exec("ROLLBACK");throw error;}
}

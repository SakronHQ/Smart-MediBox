const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const ts = require("typescript");
const { DatabaseSync } = require("node:sqlite");
require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  module._compile(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true
  }}).outputText, filename);
};
process.env.MEDIBOX_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "medibox-reliability-"));
process.env.MEDIBOX_DEVICE_TOKEN = "isolated-test-token";
const planner = require("./lib/planner.ts");
const push = require("./lib/server/notifications.ts");
const store = require("./lib/server/store.ts");
const api = require("./app/api/[...path]/route.ts");
let passed = 0;
function test(name, run) { run(); passed++; console.log("PASS", name); }
async function request(route, method, body, headers = {}) {
  return api[method](new Request("http://localhost/api/" + route, {
    method, headers: { "content-type": "application/json", ...headers },
    ...(body ? {body: JSON.stringify(body)} : {})
  }), {params: Promise.resolve({path:route.split("/")})});
}
async function main() {
  const now = Date.now(), day = planner.dayKey(now);
  const medicine = {id:"test-med",name:"Example",dosage:"Demo",meal:"After food",notes:"",
    enabled:true,start:day,end:"",updated:new Date(now).toISOString(),
    slots:[{id:"slot-a",time:"08:00",session:"Morning",days:[0,1,2,3,4,5,6]},
      {id:"slot-b",time:"08:00",session:"Morning",days:[0,1,2,3,4,5,6]}]};
  test("reject overlapping schedules",()=>assert.throws(()=>planner.validate(medicine)));
  medicine.slots.pop();
  test("Dhaka date boundary",()=>assert.equal(planner.dayKey(Date.parse("2026-12-06T18:01:00Z")),"2026-12-07"));
  test("capture is idempotent after offline gap",()=>{
    const book={medicines:[medicine],events:[],checked:Date.parse(day+"T00:00:00+06:00")};
    const end=Date.parse(day+"T09:00:00+06:00");
    planner.capture(book,end);planner.capture(book,end+1000);
    assert.equal(book.events.length,1);
  });
  test("transaction rollback preserves state",()=>{
    assert.throws(()=>store.transaction(s=>{s.version=100;throw Error("interrupted");}));
    assert.equal(store.transaction(s=>s.version),0);
  });
  assert.equal((await request("device/config","GET")).status,401);passed++;
  assert.equal((await request("medicines","POST",medicine)).status,200);
  assert.equal((await request("medicines","POST",medicine)).status,200);
  assert.equal((await request("medicines","GET")).status,200);passed++;
  assert.equal((await request("medicines/test-med","PUT",{...medicine,name:"Changed"})).status,409);passed++;
  const at=new Date(now-60000).toISOString();
  const event={id:"test-med/slot-a/"+at,medicine:"test-med",at,name:"Example",
    dosage:"Demo",meal:"After food",session:"Morning",status:"Taken"};
  const auth={authorization:"Bearer isolated-test-token"};
  for(const status of ["Taken","Taken","Ringing"])
    assert.equal((await request("device/events","POST",{events:[{...event,status}]},auth)).status,200);
  test("duplicate and late uploads preserve Taken",()=>{
    const rows=store.transaction(s=>s.events.filter(e=>e.id===event.id));
    assert.equal(rows.length,1);assert.equal(rows[0].status,"Taken");
  });
  const lateAt=new Date(now-120000).toISOString();
  const lateId="test-med/slot-a/"+lateAt;
  assert.equal((await request("device/events","POST",{events:[{...event,id:lateId,at:lateAt,status:"Missed"}]},auth)).status,200);
  assert.equal((await request("events","POST",{id:lateId,status:"Taken"})).status,200);
  test("Missed dose can be marked Taken later",()=>{
    const row=store.transaction(s=>s.events.find(e=>e.id===lateId));
    assert.equal(row.status,"Taken");
  });
  test("deviceIssue flags over-limit schedules",()=>{
    assert.ok(planner.deviceIssue([{...medicine,name:"A".repeat(41)}]));
    assert.equal(planner.deviceIssue([medicine]),null);
  });
  test("committed data is visible to a fresh database connection",()=>{
    const other=new DatabaseSync(path.join(process.env.MEDIBOX_DATA_DIR,"medibox.sqlite"));
    const saved=JSON.parse(other.prepare("SELECT value FROM planner WHERE id=1").get().value);
    assert.equal(saved.medicines.length,1);other.close();
  });
  const db=new DatabaseSync(":memory:");push.initNotifications(db);
  db.prepare("INSERT INTO subscriptions VALUES(?,?,?)").run("https://fcm.googleapis.com/test","{}",now-10000);
  const before={medicines:[],events:[],version:0,lastSeen:null,checked:now-1000,imports:[]};
  const after={...before,events:[{...event,at:new Date(now).toISOString(),status:"Scheduled"}]};
  push.enqueueChanges(db,before,after,now);
  push.enqueueChanges(db,before,after,now);
  test("notification queue deduplicates retries",()=>assert.equal(db.prepare("SELECT count(*) n FROM deliveries").get().n,1));
  let sends=0;
  await push.deliver(db,async()=>{sends++;return {};});
  await push.deliver(db,async()=>{sends++;return {};});
  test("delivered notification is not immediately resent",()=>assert.equal(sends,1));
  db.prepare("UPDATE deliveries SET retry=0").run();
  await push.deliver(db,async()=>{throw {statusCode:503};});
  test("temporary push failure keeps payload for retry",()=>{
    const row=db.prepare("SELECT retry,payload FROM deliveries").get();
    assert.ok(row.retry>Date.now());assert.ok(row.payload);
  });
  db.prepare("UPDATE deliveries SET retry=0").run();
  await push.deliver(db,async()=>{throw {statusCode:410};});
  test("expired push subscription is removed",()=>{
    assert.equal(db.prepare("SELECT count(*) n FROM subscriptions").get().n,0);
    assert.equal(db.prepare("SELECT count(*) n FROM deliveries").get().n,0);
  });
  db.prepare("INSERT INTO subscriptions VALUES(?,?,?)").run("https://fcm.googleapis.com/test","{}",now-200000);
  const lastSeen=new Date(now-100000).toISOString();
  push.enqueueChanges(db,{...before,lastSeen,checked:now-20000},{...before,lastSeen,checked:now},now);
  test("offline alert follows the heartbeat deadline",()=>{
    assert.equal(JSON.parse(db.prepare("SELECT payload FROM deliveries").get().payload).title,"Medicine box offline");
  });
  db.close();
  console.log(passed+" reliability checks passed; isolated database "+process.env.MEDIBOX_DATA_DIR);
}
main().catch(e=>{console.error(e);process.exitCode=1;});

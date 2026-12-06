#include "reminders.h"
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <WiFi.h>

#if __has_include("sync_secrets.h")
#include "sync_secrets.h"
static QueueHandle_t requests, replies;
static bool busy;
static unsigned cursor;
static uint32_t previous;
static bool started;

static String iso(uint32_t seconds) {
  time_t t=seconds; tm utc{}; gmtime_r(&t,&utc);
  char out[26]; strftime(out,sizeof(out),"%Y-%m-%dT%H:%M:%S.000Z",&utc); return out;
}
static String medId(const Book& b,unsigned i) {
  return b.remote[i].slot[0]?String(b.remote[i].medicine):String("local-")+String(i+1);
}
static String eventId(const Book& b,const Event& e) {
  const auto& r=b.remote[e.slot];
  return medId(b,e.slot)+"/"+(r.slot[0]?r.slot:"daily")+"/"+iso(e.due);
}
static void worker(void*) {
  for(;;) {
    String* payload=nullptr; xQueueReceive(requests,&payload,portMAX_DELAY);
    WiFiClientSecure client;client.setCACert(MEDIBOX_SYNC_CA);client.setHandshakeTimeout(6);
    HTTPClient http;http.setConnectTimeout(4500);http.setTimeout(5000);
    String reply;
    if(http.begin(client,MEDIBOX_SYNC_URL)){
      http.addHeader("Authorization",String("Bearer ")+MEDIBOX_SYNC_TOKEN);
      http.addHeader("Content-Type","application/json");
      const int code=http.POST(*payload);
      if(code==200 && http.getSize()<=20000) reply=http.getString();
      else Serial.printf("Device sync HTTP %d\n",code);
      http.end();
    }
    *payload=std::move(reply);xQueueSend(replies,&payload,portMAX_DELAY);
  }
}
void beginSync(){
  requests=xQueueCreate(1,sizeof(String*));replies=xQueueCreate(1,sizeof(String*));
  started=requests&&replies&&xTaskCreate(worker,"medibox-net",12288,nullptr,1,nullptr)==pdPASS;
  if(!started)Serial.println("Sync worker unavailable");
}
static bool copyText(char* dest,size_t capacity,JsonVariantConst v){
  const char* text=v.as<const char*>();if(!text||!*text||strlen(text)>=capacity)return false;
  strcpy(dest,text);return true;
}
static bool install(Book& next,JsonArrayConst rows,int version){
  if(rows.isNull()||rows.size()>kSlots)return false;
  bool used[kSlots]={};
  // Local reminders and slots referenced by an outstanding event retain their positions.
  for(unsigned i=0;i<kSlots;i++)used[i]=next.slots[i].name[0]&&!next.remote[i].slot[0];
  bool pinned[kSlots]={};
  for(unsigned i=0;i<next.count;i++)pinned[next.events[i].slot]=true;
  for(JsonObjectConst row:rows){
    Book::Remote rule{}; Reminder r{};
    if(!copyText(rule.medicine,sizeof(rule.medicine),row["medicine"])||!copyText(rule.slot,sizeof(rule.slot),row["slot"])||
       !copyText(rule.session,sizeof(rule.session),row["session"])||!copyText(r.name,sizeof(r.name),row["name"])||
       !copyText(r.dose,sizeof(r.dose),row["dose"])||!copyText(r.meal,sizeof(r.meal),row["meal"]))return false;
    int minute=row["minute"]|-1,days=row["days"]|0;
    if(minute<0||minute>=1440||days<1||days>127||!row["start"].is<unsigned>()||!row["end"].is<unsigned>())return false;
    r.minute=minute;rule.days=days;rule.start=row["start"];rule.end=row["end"];
    int pos=-1;
    for(unsigned i=0;i<kSlots;i++)if(!strcmp(book.remote[i].slot,rule.slot)&&!strcmp(book.remote[i].medicine,rule.medicine)){pos=i;break;}
    if(pos>=0){
      r.lastDay=book.slots[pos].lastDay;
      if(pinned[pos]&&(strcmp(r.name,book.slots[pos].name)||strcmp(r.dose,book.slots[pos].dose)||strcmp(r.meal,book.slots[pos].meal)||strcmp(rule.session,book.remote[pos].session)||r.minute!=book.slots[pos].minute))return false;
    }else{
      for(unsigned i=0;i<kSlots;i++)if(!used[i]&&!pinned[i]){
        bool reserved=false;
        for(JsonObjectConst other:rows)if(book.remote[i].slot[0]&&other["slot"]==book.remote[i].slot&&other["medicine"]==book.remote[i].medicine)reserved=true;
        if(!reserved){pos=i;break;}
      }
    }
    if(pos<0||used[pos])return false;
    used[pos]=true;next.remote[pos]=rule;next.slots[pos]=r;
  }
  for(unsigned i=0;i<kSlots;i++)if(!used[i]){
    if(pinned[i])return false;
    next.remote[i]={};next.slots[i]={};
  }
  next.version=version;return true;
}
static void applyReply(const String& reply){
  JsonDocument doc;if(deserializeJson(doc,reply)||!doc["ack"].is<JsonArray>()||!doc["version"].is<int>())return;
  static Book next; next=book;bool changed=false;
  unsigned n=0;
  for(unsigned i=0;i<book.count;i++){
    Event e=book.events[i];bool keep=true;
    for(JsonObjectConst ack:doc["ack"].as<JsonArrayConst>()){
      if(ack["id"]!=eventId(book,e))continue;
      if(ack["status"]=="Taken" || (ack["status"]=="Missed" && e.status!=Status::taken))keep=false;
      if(!keep)changed=true;
    }
    if(keep)next.events[n++]=e;
  }
  next.count=n;
  if(!doc["issue"].isNull())Serial.println(doc["issue"].as<const char*>());
  if(doc["rows"].is<JsonArray>()){
    static Book candidate;candidate=next;
    if(install(candidate,doc["rows"],doc["version"])){next=candidate;changed=true;Serial.println("Schedule snapshot received");}
    else Serial.println("Snapshot deferred: check free slots and pending reminders");
  }
  if(changed)saveBook(next);
}
void pollSync(){
  if(!started||!storageOK)return;
  String* response=nullptr;
  if(xQueueReceive(replies,&response,0)==pdTRUE){busy=false;applyReply(*response);delete response;}
  if(busy||WiFi.status()!=WL_CONNECTED||time(nullptr)<1577836800|| (previous && millis()-previous<15000))return;
  previous=millis();
  JsonDocument doc;doc["version"]=book.version;
  auto events=doc["events"].to<JsonArray>();
  unsigned count=min(unsigned(book.count),8U);
  for(unsigned j=0;j<count;j++){
    const Event& e=book.events[(cursor+j)%book.count];const Reminder& r=book.slots[e.slot];const auto& rule=book.remote[e.slot];
    auto v=events.add<JsonObject>();v["id"]=eventId(book,e);v["medicine"]=medId(book,e.slot);v["name"]=r.name;v["dosage"]=r.dose;
    v["meal"]=rule.slot[0]?r.meal:"Not specified";v["session"]=rule.slot[0]?rule.session:"Custom";
    v["at"]=iso(e.due);v["status"]=statusName(e.status);
    v["recorded"]=iso(e.takenAt?e.takenAt:e.status==Status::missed?e.due+kConfirmSeconds:e.silencedAt?e.silencedAt:e.due);
  }
  if(book.count)cursor=(cursor+count)%book.count;
  auto payload=new(std::nothrow) String;if(!payload)return;
  serializeJson(doc,*payload);busy=xQueueSend(requests,&payload,0)==pdTRUE;if(!busy)delete payload;
}
#else
void beginSync(){}
void pollSync(){}
#endif

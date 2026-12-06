#include "reminders.h"
#include <Preferences.h>

static Preferences prefs;
Book book{};
bool storageOK = false;

bool openBook() {
  if (!prefs.begin("medibox", false)) return false;
  book.version = -1;
  if (prefs.isKey("book2")) {
    if (prefs.getBytesLength("book2") != sizeof(book) || prefs.getBytes("book2",&book,sizeof(book)) != sizeof(book)) return false;
  } else if (prefs.isKey("book1")) {
    struct Legacy { Reminder slots[kSlots]; Event events[kEvents]; uint8_t count; } old{};
    if (prefs.getBytesLength("book1") != sizeof(old) || prefs.getBytes("book1",&old,sizeof(old)) != sizeof(old)) return false;
    memcpy(book.slots,old.slots,sizeof(old.slots)); memcpy(book.events,old.events,sizeof(old.events)); book.count=old.count;
  }
  if(book.count>kEvents)return false;
  storageOK = true;
  return true;
}

bool saveBook(const Book& updated) {
  if (!storageOK || prefs.putBytes("book2", &updated, sizeof(updated)) != sizeof(updated)) {
    storageOK = false;
    Serial.println("Storage error. Check flash and restart.");
    return false;
  }
  book = updated;
  return true;
}

const char* statusName(Status status) {
  switch (status) {
    case Status::ringing: return "Ringing";
    case Status::silenced: return "Silenced";
    case Status::taken: return "Taken";
    case Status::missed: return "Missed";
  }
  return "Unknown";
}

bool eligible(const Book::Remote& rule,const tm& local) {
  if (!rule.slot[0]) return true;
  const uint32_t date=(1900+local.tm_year)*10000+(local.tm_mon+1)*100+local.tm_mday;
  return (rule.days & (1<<local.tm_wday)) && date>=rule.start && (!rule.end || date<=rule.end);
}

void updateReminders(time_t now, const tm& local) {
  static Book next; next = book;
  bool changed = false;
  for (unsigned i = 0; i < next.count; ++i) {
    Event& e = next.events[i];
    if (e.status != Status::ringing && e.status != Status::silenced) continue;
    if (now < e.due && e.status == Status::ringing) {
      // A backwards clock correction must not extend an already sounding alarm.
      e.status = Status::silenced;
      e.silencedAt = e.due;
      changed = true;
    } else if (now >= e.due + kConfirmSeconds) {
      e.status = Status::missed;
      changed = true;
    } else if (e.status == Status::ringing && now >= e.due + kRingSeconds) {
      e.status = Status::silenced;
      e.silencedAt = e.due + kRingSeconds;
      changed = true;
    }
  }
  const int day = (1900 + local.tm_year) * 1000 + local.tm_yday;
  for (unsigned i = 0; i < kSlots && next.count < kEvents; ++i) {
    Reminder& r = next.slots[i];
    if (!r.name[0] || !eligible(next.remote[i],local) || r.minute != local.tm_hour * 60 + local.tm_min || r.lastDay >= day) continue;
    next.events[next.count++] = {uint32_t(now - local.tm_sec), 0, 0, uint8_t(i), Status::ringing};
    r.lastDay = day;
    changed = true;
  }
  if (changed) saveBook(next);
}

int selectedEvent() {
  int silenced = -1;
  for (unsigned i = 0; i < book.count; ++i) {
    if (book.events[i].status == Status::ringing) return i;
    if (book.events[i].status == Status::silenced && silenced < 0) silenced = i;
  }
  return silenced;
}

bool respond(int index, time_t now, Status response) {
  if (index < 0 || !storageOK) return false;
  static Book next; next = book;
  Event& e = next.events[index];
  if (response == Status::silenced && e.status == Status::silenced) return false;
  if (response == Status::taken) e.takenAt = now;
  else e.silencedAt = now;
  e.status = response;
  return saveBook(next);
}

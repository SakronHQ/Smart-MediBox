#include "console.h"
#include "reminders.h"
#include <sys/time.h>

static bool setClock(const char* input) {
  tm local{};
  char* end = strptime(input, "%Y-%m-%d %H:%M:%S", &local);
  if (!end || *end || local.tm_year < 120 || local.tm_year > 199) return false;
  const time_t epoch = mktime(&local);
  char normalized[20];
  strftime(normalized, sizeof(normalized), "%Y-%m-%d %H:%M:%S", &local);
  if (strcmp(input, normalized) != 0) return false;
  timeval tv{epoch, 0};
  return settimeofday(&tv, nullptr) == 0;
}

static void addReminder(char* args) {
  char* fields[4];
  for (unsigned i = 0; i < 4; ++i) {
    fields[i] = strsep(&args, "|");
    if (!fields[i] || !*fields[i]) {
      Serial.println("Use ADD HH:MM|name|dose|meal");
      return;
    }
  }
  tm local{};
  char* end = strptime(fields[0], "%H:%M", &local);
  Reminder r{};
  if (!end || *end || strlen(fields[0]) != 5 || args || strlen(fields[1]) >= sizeof(r.name) ||
      strlen(fields[2]) >= sizeof(r.dose) || strlen(fields[3]) >= sizeof(r.meal)) {
    Serial.println("Invalid time, separator or field length.");
    return;
  }
  r.minute = local.tm_hour * 60 + local.tm_min;
  strcpy(r.name, fields[1]);
  strcpy(r.dose, fields[2]);
  strcpy(r.meal, fields[3]);
  int empty = -1;
  for (unsigned i = 0; i < kSlots; ++i) {
    const Reminder& other = book.slots[i];
    if (empty < 0 && !other.name[0]) empty = i;
    if (other.minute == r.minute && !strcasecmp(other.name, r.name)) {
      Serial.println("Already scheduled at that time.");
      return;
    }
  }
  if (empty < 0) { Serial.println("All 8 slots are occupied."); return; }
  static Book next; next = book;
  next.slots[empty] = r;
  if (saveBook(next)) Serial.printf("Saved daily reminder %d.\n", empty + 1);
}

static void command(char* line) {
  if (!strncmp(line, "TIME ", 5)) {
    Serial.println(setClock(line + 5) ? "Dhaka clock set." : "Use TIME YYYY-MM-DD HH:MM:SS");
    return;
  }
  if (!storageOK) { Serial.println("Storage unavailable."); return; }
  if (!strncmp(line, "ADD ", 4)) { addReminder(line + 4); return; }
  if (!strcmp(line, "LIST")) {
    for (unsigned i = 0; i < kSlots; ++i) {
      const Reminder& r = book.slots[i];
      if (r.name[0]) Serial.printf("%u %02d:%02d | %s | %s | %s\n", i + 1, r.minute / 60, r.minute % 60, r.name, r.dose, r.meal);
    }
    Serial.printf("History %u/%u\n", book.count, kEvents);
    return;
  }
  if (!strcmp(line, "HISTORY")) {
    Serial.println("slot,due_epoch,status,silenced_epoch,taken_epoch");
    for (unsigned i = 0; i < book.count; ++i) {
      const Event& e = book.events[i];
      Serial.printf("%u,%lu,%s,%lu,%lu\n", e.slot + 1, (unsigned long)e.due, statusName(e.status),
                    (unsigned long)e.silencedAt, (unsigned long)e.takenAt);
    }
    return;
  }
  if (!strncmp(line, "ACK ", 4) || !strncmp(line, "REMOVE ", 7)) {
    const bool ack = line[0] == 'A';
    const char* input = line + (ack ? 4 : 7);
    char* end;
    const unsigned long id = strtoul(input, &end, 10);
    if (*input < '0' || *input > '9' || *end || !id || (!ack && id > kSlots)) { Serial.println("Invalid ID."); return; }
    static Book next; next = book;
    if (ack) {
      unsigned retained = 0;
      for (unsigned i = 0; i < next.count; ++i) {
        const Event& e = next.events[i];
        if (!next.remote[e.slot].slot[0] && e.due <= id && (e.status == Status::taken || e.status == Status::missed)) continue;
        next.events[retained++] = e;
      }
      if (retained == next.count) { Serial.println("No completed events in range."); return; }
      next.count = retained;
    } else {
      for (unsigned i = 0; i < next.count; ++i) {
        if (next.events[i].slot == id - 1) { Serial.println("Export and ACK this slot's history first."); return; }
      }
      if(next.remote[id-1].slot[0]) {Serial.println("Manage this schedule in the web app.");return;}
      next.slots[id - 1] = {};
    }
    if (saveBook(next)) Serial.println("Saved.");
    return;
  }
  Serial.println("TIME YYYY-MM-DD HH:MM:SS | ADD HH:MM|name|dose|meal | LIST | HISTORY | ACK due_epoch | REMOVE slot");
}

void pollConsole() {
  static char line[128];
  static size_t used;
  static bool overflow;
  for (int i = 0; i < 64 && Serial.available(); ++i) {
    const char c = Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      line[used] = '\0';
      if (overflow) Serial.println("Command too long.");
      else if (used) command(line);
      used = 0;
      overflow = false;
    } else if (used < sizeof(line) - 1) line[used++] = c;
    else overflow = true;
  }
}

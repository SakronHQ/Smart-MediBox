#pragma once
#include <Arduino.h>
#include <time.h>

constexpr unsigned kSlots = 8;
constexpr unsigned kEvents = 64;
constexpr unsigned kRingSeconds = 60;
constexpr unsigned kConfirmSeconds = 1800;

struct Reminder {
  char name[41], dose[25], meal[17];
  uint16_t minute;
  int32_t lastDay;
};

enum class Status : uint8_t { ringing, silenced, taken, missed };
struct Event {
  uint32_t due, silencedAt, takenAt;
  uint8_t slot;
  Status status;
};

struct Book {
  Reminder slots[kSlots];
  Event events[kEvents];
  uint8_t count;
  struct Remote {char medicine[81], slot[81], session[9]; uint8_t days; uint32_t start, end;} remote[kSlots];
  int32_t version;
};
bool eligible(const Book::Remote& rule, const tm& day);

extern Book book;
extern bool storageOK;
bool openBook();
bool saveBook(const Book& updated);
void updateReminders(time_t now, const tm& local);
int selectedEvent();
bool respond(int index, time_t now, Status response);
const char* statusName(Status status);

#include <Wire.h>
#include <Adafruit_SH110X.h>
#include <WiFi.h>
#include "console.h"
#include "reminders.h"
void beginSync();
void pollSync();
#if __has_include("wifi_secrets.h")
#include "wifi_secrets.h"
#else
constexpr char MEDIBOX_WIFI_SSID[] = "";
constexpr char MEDIBOX_WIFI_PASSWORD[] = "";
#endif

constexpr int kBuzzer = 5, kRed = 6, kGreen = 7;
constexpr char kTimezone[] = "BDT-6";  // UTC+06:00, Asia/Dhaka.
Adafruit_SH1106G display(128, 64, &Wire, -1, 100000, 100000);
bool oledReady;
bool greenFeedback;
uint32_t takenMs;
uint8_t viewPage = 0;
uint32_t pageMs = 0;

struct Button {
  uint8_t pin;
  bool raw, stable;
  uint32_t changedAt;
  void begin() {
    pinMode(pin, INPUT_PULLUP);
    raw = stable = digitalRead(pin) == LOW;
  }
  bool pressed(uint32_t ms) {
    const bool down = digitalRead(pin) == LOW;
    if (down != raw) { raw = down; changedAt = ms; }
    if (stable == raw || ms - changedAt < 35) return false;
    stable = raw;
    return stable;
  }
};
Button btn{13};

void setup() {
  Serial.begin(115200);
  for (int pin : {kBuzzer, kRed, kGreen}) {
    digitalWrite(pin, LOW);
    pinMode(pin, OUTPUT);
  }
  btn.begin();
  // Quick hardware self-check at boot so wiring/polarity issues show immediately.
  digitalWrite(kRed, HIGH); digitalWrite(kGreen, HIGH); digitalWrite(kBuzzer, HIGH);
  delay(80);
  digitalWrite(kBuzzer, LOW);
  delay(170);
  digitalWrite(kRed, LOW); digitalWrite(kGreen, LOW);
  if (Wire.begin(8, 9, 100000)) {
    for (uint8_t addr : {0x3C, 0x3D}) {
      Wire.beginTransmission(addr);
      if (Wire.endTransmission() == 0 && display.begin(addr, false)) { oledReady = true; break; }
    }
  }
  if (!oledReady) Serial.println("OLED unavailable.");
  if (!openBook()) Serial.println("Storage unavailable.");
  setenv("TZ", kTimezone, 1);
  tzset();
  if (MEDIBOX_WIFI_SSID[0]) {
    WiFi.mode(WIFI_STA);
    WiFi.setAutoReconnect(true);
    WiFi.begin(MEDIBOX_WIFI_SSID, MEDIBOX_WIFI_PASSWORD);
    configTzTime(kTimezone, "pool.ntp.org", "time.google.com");
  }
  beginSync();
  Serial.println("MEDIBOX ready. Send HELP for commands.");
}

// Advance through long labels without moving the other lines of the alarm screen.
void drawLine(uint8_t y, const char* text, uint32_t tick = 0) {
  constexpr size_t width = 21;
  const size_t len = strlen(text);
  const size_t last = len > width ? len - width : 0;
  const size_t offset = last ? min(size_t(tick % (last + 3)), last) : 0;
  display.setCursor(0, y);
  for (size_t i = offset; i < len && i < offset + width; ++i) display.write(text[i]);
}

void render(const tm& local, bool validClock, int active, uint32_t ms) {
  if (!oledReady) return;
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(SH110X_WHITE);
  char line[40];
  if (!storageOK || !validClock) {
    drawLine(0, "MEDIBOX");
    drawLine(20, storageOK ? "Set clock to start" : "Storage unavailable");
    drawLine(36, storageOK ? "Serial TIME or NTP" : "Check flash / restart");
  } else if (active >= 0) {
    const Event& e = book.events[active];
    const Reminder& r = book.slots[e.slot];
    drawLine(0, statusName(e.status));
    drawLine(12, r.name, ms / 600);
    drawLine(24, r.dose, ms / 600);
    snprintf(line, sizeof(line), "%02u:%02u  %s", r.minute / 60, r.minute % 60, r.meal);
    drawLine(36, line, ms / 600);
    drawLine(53, e.status == Status::ringing ? "Press: Silence" : "Press: Mark TAKEN");
  } else if (viewPage == 1) {
    drawLine(0, "LOCAL TIME (BDT)");
    display.setTextSize(2);
    strftime(line, sizeof(line), "%H:%M:%S", &local);
    display.setCursor(16, 18);
    display.print(line);
    display.setTextSize(1);
    strftime(line, sizeof(line), "%a %d %b %Y", &local);
    drawLine(42, line);
    drawLine(54, "Press: Schedules");
  } else if (viewPage == 2) {
    drawLine(0, "SCHEDULES");
    uint8_t y = 12, shown = 0;
    for (unsigned i = 0; i < kSlots && shown < 3; ++i) {
      if (!book.slots[i].name[0]) continue;
      snprintf(line, sizeof(line), "%02u:%02u %s", book.slots[i].minute / 60, book.slots[i].minute % 60, book.slots[i].name);
      drawLine(y, line);
      y += 13;
      shown++;
    }
    if (!shown) drawLine(26, "No schedules");
    drawLine(54, "Press: History");
  } else if (viewPage == 3) {
    snprintf(line, sizeof(line), "HISTORY (%u/%u)", book.count, kEvents);
    drawLine(0, line);
    uint8_t y = 12, shown = 0;
    for (int i = int(book.count) - 1; i >= 0 && shown < 3; --i) {
      const Event& e = book.events[i];
      time_t due = e.due; tm dtm{}; localtime_r(&due, &dtm);
      snprintf(line, sizeof(line), "%02d:%02d %c %s", dtm.tm_hour, dtm.tm_min, statusName(e.status)[0], book.slots[e.slot].name);
      drawLine(y, line);
      y += 13;
      shown++;
    }
    if (!shown) drawLine(26, "No history yet");
    drawLine(54, "Press: Home");
  } else {
    strftime(line, sizeof(line), "MEDIBOX   %H:%M:%S", &local);
    drawLine(0, line);
    drawLine(12, WiFi.status() == WL_CONNECTED ? "WiFi connected" : "WiFi offline");
    int best = -1;
    time_t soonest = INT64_MAX;
    for (unsigned i = 0; i < kSlots; ++i) {
      const Reminder& r = book.slots[i];
      if (!r.name[0]) continue;
      tm candidate=local;
      const auto& rule=book.remote[i];
      const unsigned today=(local.tm_year+1900)*10000+(local.tm_mon+1)*100+local.tm_mday;
      if(rule.start>today){
        candidate.tm_year=rule.start/10000-1900;candidate.tm_mon=rule.start/100%100-1;candidate.tm_mday=rule.start%100;
      }
      candidate.tm_hour=r.minute/60;candidate.tm_min=r.minute%60;candidate.tm_sec=0;
      for(int d=0;d<=7;d++,candidate.tm_mday++){
        time_t at=mktime(&candidate);
        if(at<=time(nullptr) || (candidate.tm_year+1900)*1000+candidate.tm_yday<=r.lastDay || !eligible(rule,candidate))continue;
        if(at<soonest){best=i;soonest=at;}break;
      }
    }
    if (best < 0) drawLine(30, "No reminders");
    else {
      const Reminder& r = book.slots[best];
      snprintf(line, sizeof(line), "Next %02u:%02u", r.minute / 60, r.minute % 60);
      drawLine(27, line);
      drawLine(38, r.name, ms / 600);
    }
    if (book.count >= kEvents) drawLine(54, "FULL: export history");
    else if (greenFeedback) drawLine(54, "Taken recorded");
    else if (book.count >= kEvents - kSlots) drawLine(54, "Export history soon");
  }
  display.display();
}

void loop() {
  pollConsole();
  pollSync();
  const uint32_t ms = millis();
  const time_t now = time(nullptr);
  tm local{};
  const bool validClock = now >= 1577836800 && now < 4102444800LL && localtime_r(&now, &local);
  static time_t lastUpdate;
  if (validClock && storageOK && now != lastUpdate) {
    lastUpdate = now;
    updateReminders(now, local);
  }
  int active = validClock && storageOK ? selectedEvent() : -1;
  const bool clicked = btn.pressed(ms);
  static int displayedEvent = -1;
  static uint32_t displayedDue;
  static uint8_t displayedSlot;
  if (clicked) {
    if (active >= 0 && active == displayedEvent && book.events[active].due == displayedDue &&
        book.events[active].slot == displayedSlot) {
      if (book.events[active].status == Status::ringing) {
        respond(active, now, Status::silenced);
      } else if (respond(active, now, Status::taken)) {
        greenFeedback = true; takenMs = ms; viewPage = 0;
      }
    } else if (active < 0 && validClock && storageOK) {
      viewPage = (viewPage + 1) % 4;
      pageMs = ms;
    }
  }
  if (viewPage && ms - pageMs >= 15000) viewPage = 0;
  active = validClock && storageOK ? selectedEvent() : -1;
  bool ringing = active >= 0 && book.events[active].status == Status::ringing;
  if (greenFeedback && ms - takenMs >= 2000) greenFeedback = false;
  digitalWrite(kGreen, greenFeedback);
  digitalWrite(kRed, active >= 0 || ((!storageOK || book.count == kEvents) && ms % 1000 < 500));
  digitalWrite(kBuzzer, ringing && ms % 1000 < 350);
  static uint32_t lastDraw;
  if (clicked || active != displayedEvent || ms - lastDraw >= 250) {
    lastDraw = ms;
    if (active >= 0) {
      displayedDue = book.events[active].due;
      displayedSlot = book.events[active].slot;
    }
    displayedEvent = active;
    render(local, validClock, active, ms);
  }
  delay(2);
}

#include <Adafruit_SH110X.h>
#include <Wire.h>

constexpr uint8_t addresses[] = {0x3C, 0x3D};
Adafruit_SH1106G display(128, 64, &Wire, -1, 100000, 100000);
uint8_t respondingAddress = 0;
const char* result;

const char* testDisplay() {
  if (!Wire.begin(8, 9, 100000)) {
    return "I2C start failed on GPIO8/GPIO9.";
  }
  for (uint8_t address : addresses) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) {
      respondingAddress = address;
      break;
    }
  }
  if (!respondingAddress) {
    return "No I2C response at 0x3C or 0x3D.";
  }
  if (!display.begin(respondingAddress, false)) {
    return "SH1106 driver initialization failed.";
  }

  display.clearDisplay();
  display.drawRect(0, 0, display.width(), display.height(), SH110X_WHITE);
  display.setTextColor(SH110X_WHITE);
  display.setTextSize(2);
  display.setCursor(22, 12);
  display.print(F("MEDIBOX"));
  display.setTextSize(1);
  display.setCursor(31, 42);
  display.print(F("SH1106 TEST"));
  display.display();
  return "Check for MEDIBOX, SH1106 TEST and four border edges.";
}

void setup() {
  Serial.begin(115200);
  result = testDisplay();
}

void loop() {
  Serial.print(F("[SH1106 test] "));
  if (respondingAddress) {
    Serial.printf("I2C 0x%02X. ", static_cast<unsigned>(respondingAddress));
  }
  Serial.println(result);
  delay(2000);  // The static image stays visible between serial reports.
}

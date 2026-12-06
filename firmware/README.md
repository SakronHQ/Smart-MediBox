# MEDIBOX standalone reminder firmware

## Phase 5 Wi-Fi device sync

The private build in `build/wifi-private` also contains the server token, Wi-Fi credentials and trusted TLS certificate. Keep it private. Upload using the PowerShell command below from the repository root, with Serial Monitor closed.

```powershell
& 'C:/Program Files/Arduino IDE/resources/app/lib/backend/resources/arduino-cli.exe' upload --fqbn 'esp32:esp32:esp32s3:FlashSize=16M,PSRAM=opi,USBMode=hwcdc,CDCOnBoot=default' --port COM11 --input-dir './firmware/build/wifi-private' './firmware/MEDIBOX_FIRMWARE'
```

The board needs the same LAN as the PC and a valid clock for certificate verification (NTP or the TIME command). Every 15 seconds it sends up to eight persisted events to the HTTPS device endpoint, receives web confirmations and downloads changed schedules. TLS runs on a separate task while buttons and alarms continue locally. Weekly repeat days and date ranges apply offline. Web Taken confirmations are applied when the corresponding local event is exchanged. Confirmed terminal records are released from NVS after server acknowledgment.

Local serial schedules share the eight slots with remotely managed schedules. Remove local schedules only when you intend to free their slots. A snapshot that cannot fit, or an edit that would replace an outstanding event's medicine details, is deferred as a whole. The previous plan continues. Check Serial Monitor for the reason and the dashboard for **Schedule synced**.

For a source build install **ArduinoJson 7** alongside the display libraries. The private `sync_secrets.h` holds MEDIBOX_SYNC_URL, MEDIBOX_SYNC_TOKEN and MEDIBOX_SYNC_CA (PEM). If the server address or certificate changes, update this header and rebuild. For old standalone firmware keep its existing data until you have confirmed the upgrade. The upgrade reads the original NVS book on first use.

Open [MEDIBOX_FIRMWARE.ino](MEDIBOX_FIRMWARE/MEDIBOX_FIRMWARE.ino) in Arduino IDE. This build uses the SH1106-compatible OLED verified on the device. The ESP32 system clock supplies the time in Asia/Dhaka (UTC+06:00).

## Connections and upload

Disconnect the USB cable before wiring. The following diagram matches the GPIO numbers in the current firmware. Read the **printed pin labels** on your ESP32-S3 board and OLED.

```text
ESP32-S3 USB       <--- USB power
ESP32-S3 3V3       ---> OLED VCC
ESP32-S3 GND       ---> OLED GND
ESP32-S3 GPIO8     ---> OLED SDA
ESP32-S3 GPIO9     ---> OLED SCL

ESP32-S3 GPIO5 ---> 330 Ω ---> red LED anode (+)
ESP32-S3 GPIO7 ---> 330 Ω ---> green LED anode (+)
red LED cathode (-) --------> common GND
green LED cathode (-) ------> common GND

ESP32-S3 GPIO4 ---> SILENCE button ---> common GND
ESP32-S3 GPIO3 ---> TAKEN button ----> common GND

ESP32-S3 GPIO6 ----------------> active buzzer/module signal or (+)
active buzzer/module GND/(-) --> common GND
```

The two buttons are **normally open**. Pressing either button connects its GPIO to ground. The firmware enables each pin's internal pull-up, so no external pull-up resistor is needed. For LEDs, the **long leg/anode** connects through its resistor to the GPIO and the **short leg/flat-side cathode** connects to ground.

For direct buzzer wiring, use a **3.3 V active buzzer module** whose signal input is designed for an ESP32 GPIO and whose current is within the GPIO/module rating. Connect the module VCC to 3V3, module GND to common GND, and module IN/SIG to GPIO6. For a two-wire 3.3 V active buzzer, connect its positive lead to GPIO6 and negative lead to GND only when its datasheet confirms the current is safe for a GPIO. Do not connect a 5 V buzzer directly to GPIO6. Do not connect a bare coil, passive speaker, or high-current buzzer directly to a GPIO.

| Part | Connection |
| --- | --- |
| OLED | VCC to 3V3, GND to GND, SDA to GPIO8, SCL to GPIO9. The driver checks 0x3C and 0x3D. |
| Active buzzer module | VCC → 3V3, GND → common GND, IN/SIG → GPIO6. Use direct GPIO drive only for a 3.3 V, GPIO-compatible low-current module. |
| Red and green LEDs | GPIO5 for red, GPIO7 for green. Each pin connects through its own 330 Ω resistor to the LED anode. Cathodes to ground. |
| Buttons | Silence connects GPIO4 to ground. Taken connects GPIO3 to ground. Both use internal pull-ups. GPIO3 is a strapping pin on the S3, so release Taken during reset and check the header against your board revision. |

The OLED tested on this device responded at **0x3C** with the **SH1106** driver. Leave any OLED reset pin unconnected if your module has only the four labelled I2C pins. There is **no DS3231 module** in this build. Wi-Fi/NTP provides the time after power-up. Keep the **TAKEN button released while powering or resetting the ESP32**, because GPIO3 is a boot strapping pin. The exact board revision and the buzzer's rated current still need checking against the physical parts. [Espressif DevKitC-1 reference pinout](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html)

Use Espressif's Arduino board package **3.3.12**, **ESP32S3 Dev Module**, **16 MB flash**, and **OPI PSRAM**. Install **Adafruit SH110X** with its GFX and BusIO dependencies from Library Manager. The ESP32 package supplies Preferences, Wire and WiFi. For the UART connector use **USB CDC On Boot → Disabled**. For native USB use **Hardware CDC and JTAG** with **USB CDC On Boot → Enabled**.

Select the ESP32 port (previously COM11) and upload the main sketch. Serial Monitor uses **115200 baud** and **Newline**. The [standalone OLED diagnostic](diagnostics/SH1106_TEST/SH1106_TEST.ino) is retained for reference.

To upload the prebuilt offline firmware on this machine, close Serial Monitor and run the following PowerShell commands. If Windows assigned a different port, replace COM11. The binaries contain no network credentials.

```powershell
Set-Location 'D:\Uni Project\Raski project'
& 'C:/Program Files/Arduino IDE/resources/app/lib/backend/resources/arduino-cli.exe' upload --fqbn 'esp32:esp32:esp32s3:FlashSize=16M,PSRAM=opi,USBMode=hwcdc,CDCOnBoot=default' --port COM11 --input-dir '.\firmware\build\esp32s3' '.\firmware\MEDIBOX_FIRMWARE'
```

## Set the clock

After a complete loss of power, the device waits for a usable clock and displays **Set clock to start**. Schedules and event records survive. During an internet outage, a previously set clock continues while the ESP32 has power. Timing accuracy depends on the ESP32 oscillator.

- **Offline setup.** Send `TIME YYYY-MM-DD HH:MM:SS` using the current Dhaka date and time. To generate the command in Windows PowerShell, use the line below, then paste its output into Serial Monitor.
- **Automatic setup.** For NTP on startup or reconnection, create a local `wifi_secrets.h` beside the main sketch, following the example below. Set your own 2.4 GHz Wi-Fi credentials and upload again. The OLED reports Wi-Fi connectivity independently of clock readiness. The file is ignored by Git.

```powershell
[TIMEZONEINFO]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow, 'Bangladesh Standard Time').ToString("'TIME' yyyy-MM-dd HH:mm:ss")
```

```cpp
#define MEDIBOX_WIFI_SSID "your-network"
#define MEDIBOX_WIFI_PASSWORD "your-password"
```

## Manage reminders

| Serial command | Effect |
| --- | --- |
| `ADD 08:30\|Example\|Demo dose\|After food` | Save a daily schedule in Dhaka time. Use the name, dose and meal instructions from your own schedule. The plain-text command below shows the literal separators. |
| `LIST` | Show slot IDs, times, labels and history usage. |
| `HISTORY` | Print all stored event records. Capture this and the slot list before acknowledging an export. Event times use UTC Unix seconds. A zero action timestamp means the action has not occurred. |
| `ACK due_epoch` | After saving the export, release terminal records scheduled at or before this inclusive Unix timestamp. Ringing and silenced records stay on the device. |
| `REMOVE slot` | Remove a schedule after its history has been exported and acknowledged. |
| `HELP` | Show the available commands. |

```text
ADD 08:30|Example|Demo dose|After food
```

There are eight daily schedule slots. Different times can use the same medicine name. Labels support 40 bytes for name, 24 for dose and 16 for meal text. Use ASCII for the built-in OLED font. The same medicine and time pair can be added once.

## What happens at reminder time

The ESP32 commits due events and their schedule-day markers together in Preferences before sounding the buzzer. The OLED shows the selected medicine, dose, scheduled time and meal label. Long labels scroll. The red LED indicates an outstanding reminder. The Silence button mutes the displayed reminder. Taken records confirmation, stops its alarm and lights the green LED for two seconds.

Simultaneous doses have separate events. Ringing events take priority on screen, followed by silenced events. Each button acts on the displayed event. Each occurrence can ring for up to 60 seconds from its due time and can be confirmed for 30 minutes. Outstanding events resume with their original deadline after a restart once the clock is available. A due minute spent entirely without power or valid time cannot trigger an alarm.

The device retains up to 64 event records. **Export history soon** appears from 56 records. At capacity or on storage failure the red LED flashes when idle. A full log preserves previous records and prevents new alarms until completed records are exported and acknowledged. If the display shows **Storage unavailable**, check flash and restart. The firmware preserves the stored data on read failure.

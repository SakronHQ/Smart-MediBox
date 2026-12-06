# Smart-MediBox

An IoT medicine reminder system combining an **ESP32-S3** hardware unit (OLED display, buzzer, status LEDs, physical buttons) with a **Next.js + SQLite** local web planner, **HTTPS LAN sync**, and **Web Push** browser notifications (all schedules in `Asia/Dhaka`, UTC+06:00).

## How It Works

```text
+---------------------------+        HTTPS :3443         +---------------------------+
|     ESP32-S3 MediBox      | <------------------------> |   device-gateway.mjs      |
|  - SH1106 OLED (0x3C)     |   POST /api/device/exchange|   (TLS -> 127.0.0.1:3000) |
|  - Buzzer, Red/Green LEDs |   every 15s (FreeRTOS)     +-------------+-------------+
|  - Silence / Taken btns   |                                          |
|  - NVS flash persistence  |                                          v
+---------------------------+                            +---------------------------+
                                                         |   Next.js App (:3000)     |
+---------------------------+     HTTP + Web Push        |  - SQLite (medibox.sqlite)|
|   Browser (127.0.0.1)     | <------------------------> |  - Schedule & History UI  |
|  - Dashboard / Medicines  |                            |  - Push worker (10s loop) |
+---------------------------+                            +---------------------------+
```

- **Local-first alarm loop:** The ESP32 stores up to **8 active schedule slots** and **64 event records** in NVS (`Preferences`). Alarms ring for up to **60 seconds** and stay confirmable for **30 minutes** before being marked `Missed`, even if Wi-Fi or the PC is offline.
- **Sync & reconciliation:** Every 15 seconds, a background FreeRTOS task sends buffered events to `POST /api/device/exchange` and downloads schedule updates. `Taken` has highest precedence (`Taken > Missed > Silenced > Ringing > Scheduled`), so confirming on either the box or the web app reconciles both sides.
- **Device limits:** Max **8 active reminder times**, **40-byte** medicine names, **24-byte** dosages, and **16-byte** meal labels (ASCII). Oversize plans stay pending with a warning on the web Overview.
- **Clock:** There is no external RTC (DS3231). On power-up, time is obtained via **Wi-Fi NTP** or the Serial `TIME` command before alarms run.

---

## Hardware Connection Diagram

> Disconnect USB power before wiring.

```text
ESP32-S3 USB       <--- 5V USB Power / Serial
ESP32-S3 3V3       ---> OLED VCC  &  Buzzer Module VCC
ESP32-S3 GND       ---> Common GND (OLED, Buzzer, LEDs, Button)

OLED Display (SH1106 / SSD1306 I2C, 0x3C or 0x3D)
ESP32-S3 GPIO8     ---> OLED SDA
ESP32-S3 GPIO9     ---> OLED SCL

Status LEDs
ESP32-S3 GPIO6     ---> 330 Ω resistor ---> Red LED anode (+)   ---> Cathode (-) to GND
ESP32-S3 GPIO7     ---> 330 Ω resistor ---> Green LED anode (+) ---> Cathode (-) to GND

Button (Normally Open, internal pull-up enabled)
ESP32-S3 GPIO13    ---> Push button ---> Common GND

Active Buzzer (3.3 V GPIO-safe module)
ESP32-S3 GPIO5     ---> Buzzer IN / SIG (do not wire a 5 V or bare coil directly)
```

| Component | Pin | Behavior |
| --- | --- | --- |
| OLED (SH1106) | `GPIO8` (SDA), `GPIO9` (SCL) | Displays clock, Wi-Fi status, next dose, schedules, history, and active alarm |
| Active Buzzer | `GPIO5` | Pulses during `Ringing` state (up to 60s) + short chirp on boot |
| Red LED | `GPIO6` (+ 330 Ω) | On during active/silenced alarm; blinks when storage full/error |
| Green LED | `GPIO7` (+ 330 Ω) | Lights for 2 seconds when a dose is confirmed `Taken` |
| Control Button | `GPIO13` → GND | **During alarm:** 1st press = Silence, 2nd press = Mark `Taken`. **When idle:** cycles Home → Big Clock → Schedules → History |

---

## Project Structure

- [web/](web/) — Next.js 16 + React 19 + `node:sqlite` planner, Web Push worker, and HTTPS `device-gateway.mjs`
- [firmware/MEDIBOX_FIRMWARE/](firmware/MEDIBOX_FIRMWARE/) — ESP32-S3 Arduino firmware
- [firmware/diagnostics/SH1106_TEST/](firmware/diagnostics/SH1106_TEST/) — Standalone OLED test sketch
- [docs/PROGRESS.md](docs/PROGRESS.md) — Phase-by-phase build and verification log

---

## How to Run

### 1. Start the Web App & Device Gateway (`web/`)

Requires **Node.js 22.13+ or 24**.

1. Create `web/.env.local` with your device bearer token:
   ```env
   MEDIBOX_DEVICE_TOKEN=your-random-secret-token
   ```
2. Place your LAN TLS certificate and key in `web/.device-tls/cert.pem` and `web/.device-tls/key.pem` (SAN matching your PC's LAN IP, e.g. `192.168.0.100`).
3. Install, build, and start the web app (Terminal 1):
   ```powershell
   cd web
   npm ci
   npm run build
   npm start
   ```
4. Start the HTTPS device gateway (Terminal 2, using your PC's LAN IP):
   ```powershell
   cd web
   $env:MEDIBOX_LAN_IP='192.168.0.100'
   npm run gateway
   ```
5. Open **http://127.0.0.1:3000** in your browser. Allow TCP port `3443` on your private network in Windows Firewall.

### 2. Configure & Flash the ESP32-S3 (`firmware/`)

1. Create `firmware/MEDIBOX_FIRMWARE/wifi_secrets.h` (2.4 GHz Wi-Fi):
   ```cpp
   #pragma once
   #define MEDIBOX_WIFI_SSID "your-2.4ghz-ssid"
   #define MEDIBOX_WIFI_PASSWORD "your-password"
   ```
2. Create `firmware/MEDIBOX_FIRMWARE/sync_secrets.h` matching your `.env.local` token and `.device-tls/cert.pem`:
   ```cpp
   #pragma once
   #define MEDIBOX_SYNC_URL "https://192.168.0.100:3443/api/device/exchange"
   #define MEDIBOX_SYNC_TOKEN "your-random-secret-token"
   static const char MEDIBOX_SYNC_CA[] = R"PEM(-----BEGIN CERTIFICATE-----
   ...
   -----END CERTIFICATE-----
   )PEM";
   ```
3. In Arduino IDE / `arduino-cli` (ESP32 core `3.3.12`, **ESP32S3 Dev Module**, `16M Flash`, `OPI PSRAM`), install **Adafruit SH110X** (with GFX & BusIO) and **ArduinoJson 7**, then compile and upload to your ESP32-S3 port (e.g. `COM11`).

### 3. Serial Commands (`115200 baud`, Newline)

| Command | Purpose |
| --- | --- |
| `TIME YYYY-MM-DD HH:MM:SS` | Set Dhaka clock manually (offline fallback) |
| `ADD HH:MM\|Name\|Dose\|Meal` | Add a local daily schedule |
| `LIST` | List saved slots and event count |
| `HISTORY` | Export buffered event records |
| `ACK due_epoch` | Release local completed records up to `due_epoch` |
| `REMOVE slot` | Delete a local-only schedule slot |
| `HELP` | Show command summary |

---

## Verification

Run typecheck, production build, and the isolated reliability suite from `web/`:

```powershell
cd web
npx tsc --noEmit
npm run build
node reliability.cjs
```

Detailed guides: [Web README](web/README.md) · [Firmware README](firmware/README.md) · [Progress Log](docs/PROGRESS.md)

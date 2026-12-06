# MEDIBOX progress

## Hardware

- The ESP32-S3 N16R8 build uses the SH1106-compatible OLED on GPIO8/GPIO9. The device reported 0x3C and the user confirmed that the SH1106 diagnostic displayed correctly.
- The user confirmed that the project has no DS3231 and requested direct development without further hardware checkpoints.
- Buzzer, LEDs and button behavior still require physical confirmation.

## Phase 2 — Standalone firmware

- Implemented local time entry, optional Wi-Fi/NTP time sync, daily schedules, alarm timeout, separate silencing and intake confirmation, and OLED output.
- Implemented persistent schedules and event history with one occurrence per schedule per local day. Added serial commands for provisioning and history export.
- Built for ESP32-S3 N16R8 with Espressif core 3.3.12 (459,144 program bytes, 31,112 global RAM bytes) and exported the offline binaries. The build used local copies of the installed Adafruit library versions.
- Hardware operation of this build is unverified. The external RTC is omitted. Full power loss requires fresh time from the user or NTP before scheduling resumes.
- [Firmware setup and operating limits](../firmware/README.md)

## Phase 3 — Local web application

- Implemented the responsive dashboard, medicine management, multi-time weekly scheduling and date-filtered history in Next.js. Browser confirmations and schedule snapshots persist in IndexedDB.
- Production compilation and TypeScript checks passed. Device synchronization is pending. Phase 4 adds shared persistent storage and API routes. [Local app setup](../web/README.md)

## Phase 4 — Local storage and API

- Added the transactional SQLite storage adapter, browser data import, medicine and schedule APIs, event history, device authentication, schedule snapshots and heartbeat reporting. The web UI now reads and writes the server planner.
- Production compilation and TypeScript checks passed. The local server returned a successful storage health response. Physical ESP32 integration is the next phase.

## Phase 5 — Device integration

- Added authenticated HTTPS exchange, durable schedule versioning, weekday/date filtering, event upload and reconciliation, heartbeat reporting and dashboard sync status. Network I/O runs independently of the local alarm loop.
- Built the web app and configured private LAN TLS ingress. A certificate-verified request without credentials returned HTTP 401. Physical upload, button-to-web history and offline reconnection on the user's device are unverified.

## Phase 6 — Browser notifications

- Added per-browser opt-in, a service worker, persistent subscriptions and VAPID credentials, a transactional delivery queue and background Web Push delivery in the running Next.js process.
- Supports due reminders, reported missed doses, taken confirmations, schedule changes and loss of heartbeat. Actual delivery to a user browser requires permission and an internet connection and remains unverified.

## Phase 7 — Reliability verification

- Added a repeatable isolated software check at web/reliability.cjs. Run node reliability.cjs from web.
- Checked duplicate schedule rejection, Dhaka midnight, offline event capture, transaction rollback, device token rejection, duplicate medicine creation, stale revision rejection, duplicate and out-of-order event uploads, committed database persistence, notification deduplication, retry retention, expired subscriptions and heartbeat timeout.
- These checks use an isolated temporary database and simulated push delivery. Real board restart recovery, simultaneous alarms, full power loss, Wi-Fi reconnection and browser push reception remain unverified.

# MEDIBOX local planner

Use Node.js 22.13+ or 24 and npm. From this directory run `npm ci`, `npm run build`, then `npm start`. Open http://127.0.0.1:3000. For development use `npm run dev`.

Open Medicines to add a medicine, dosage and repeat days. Each medicine can have several times. Schedule uses Asia/Dhaka. Due entries can be marked taken or missed in Schedule or History. History preserves the medicine details from the scheduled occurrence when a medicine is edited or deleted.

## Phase 4 storage

The Next.js server owns the planner in `web/data/medibox.sqlite`. SQLite transactions commit schedule changes and due-event snapshots together. Set `MEDIBOX_DATA_DIR` to an absolute directory to move the database. On cloud hosting use a single Node service with a persistent writable volume mounted there. Ephemeral serverless filesystems cannot retain this database. Stop the service before copying the entire data directory for backup.

Open the same address in the original browser profile once to import its Phase 3 IndexedDB records. The server records an import fingerprint in the same transaction. Reopening the browser safely retries the import. The original records remain in IndexedDB. A conflicting medicine revision returns HTTP 409.

## Local API

Browser routes are intended for a trusted local workspace. Keep the default loopback binding. For a hosted deployment restrict network access to the personal workspace and use HTTPS. The server reads the ESP32 bearer token from `MEDIBOX_DEVICE_TOKEN` in its environment or private `.env.local`. Restart after changing it. Provision the same token on the device during Phase 5.

| Route | Contract |
| --- | --- |
| GET /api/health, /api/planner | Storage health or current planner snapshot including last heartbeat. |
| GET /api/medicines, /api/schedules, /api/events | Medicine list, flattened schedules, or dose history. |
| POST /api/medicines | Create a Medicine from the TypeScript planner model. Supply a stable client-generated ID and ISO revision timestamp. |
| PUT or DELETE /api/medicines/{id} | Send the prior updated timestamp in If-Match. PUT supplies the full replacement with a fresh revision. |
| POST /api/schedules | Supply medicine ID in medicine, plus slot id, session, HH:MM time and days (Sunday=0). |
| POST /api/events | Supply an existing occurrence id and status Taken or Missed. |
| GET /api/device/config | Timezone, schedule version and heartbeat interval. |
| POST /api/device/sync | Send an empty JSON object to fetch the current version, full medicine schedules and taken confirmations. Missing schedules have been removed. |
| POST /api/device/heartbeat | Send an empty JSON object. The server records arrival time. Overview reports offline after 90 seconds. |
| POST /api/device/events | Send an events array (up to 128 Dose snapshots). Each occurrence ID joins medicine ID, slot ID and canonical UTC scheduled timestamp with slashes. Acknowledged IDs are returned after commit. Taken has highest precedence, followed by Missed, Silenced, Ringing and Scheduled. |

POST and PUT use JSON. All device routes require `Authorization: Bearer <device token>`.

## Phase 5 LAN connection

Start the loopback app on port 3000. In another PowerShell window in this directory run:

```powershell
$env:MEDIBOX_LAN_IP='192.168.0.100'
node device-gateway.mjs
```

The gateway binds TCP 3443 to that LAN address and forwards only POST /api/device/exchange to the app. Use a reserved LAN address on the router. Windows Firewall must permit that port from the box on the private LAN. The local TLS key and certificate are in the ignored .device-tls directory. When moving to a new address or renewing the certificate, provision an HTTPS certificate with the device-facing hostname/IP in its SAN and rebuild the firmware with the matching trust anchor. Keep the private key on the server.

Exchange commits events and heartbeat together and returns acknowledgments, the authoritative statuses and a new schedule snapshot when the device version differs. The dashboard compares the next reported device version with the server version. The box supports eight total times, medicine names up to 40 bytes and dosages up to 24 bytes. Oversize plans remain pending. [Firmware upload and offline behavior](../firmware/README.md)

## Phase 6 browser notifications

Open Overview on the local app and choose **Enable notifications**, then allow the browser prompt. Each browser subscribes separately. Use **Turn off notifications** on the same browser to unsubscribe. If permission was denied, change it in the browser's site settings. Use loopback locally or HTTPS on a hosted site. The browser and operating system must support Web Push and allow notifications.

The running Next.js Node process checks every ten seconds even with the tab closed. Delivery requires the PC to stay awake and the server and browser to reach the browser vendor's push service. Due alerts expire five minutes after their scheduled time. Taken and missed alerts reflect recorded events. Offline alerts follow a previously observed heartbeat going silent for 90 seconds. Subscription, VAPID key pair, and delivery records persist in the local SQLite database. For deployment set MEDIBOX_VAPID_SUBJECT to a real operator contact URI and maintain the same database when restarting. Push notifications can show medicine details on the device lock screen. ESP32 alarms continue independently.

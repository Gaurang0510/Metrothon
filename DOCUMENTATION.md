# GullyPass / ParkSetu Nagpur — Project Documentation

## 1. Project Overview

**GullyPass** (also referred to as **ParkSetu Nagpur**) is a **zero-hardware, digital-twin micro-parking platform** built for busy market districts in Nagpur: **Sitabuldi**, **Dharampeth**, and **Sadar**.

Instead of installing expensive ground sensors, cameras, or automated booms on crowded side lanes, GullyPass combines:
- **1-tap Lane Captain reports** (`EMPTY`, `HALF`, `FULL`) submitted from authorized curb watchmen/captains,
- **Crowd-sourced Driver check-ins** (`I Parked Here` with automatic 60-minute release),
- **Time-of-day demand priors** modeled for Nagpur market rush hours, and
- **Alternate-day Odd/Even parking rules** enforced dynamically across every lane.

The result is a real-time digital-twin map showing drivers where parking is **open**, **filling fast**, **full**, or **closed by Odd/Even rule** — paired with time-slot reservations, unique QR passes, Captain QR scanning, expiry/overstay penalties, multilingual UI (**English, Hindi, Marathi**), and a Traffic Police / Admin command center.

---

## 2. Tech Stack & Architecture

| Layer | Technology | Purpose |
| --- | --- | --- |
| **Frontend** | React 19, Vite 8, TypeScript, Tailwind CSS v4, React Router 7 | Responsive web app across Driver, Captain, Admin, and Demo views |
| **Icons & QR** | `lucide-react`, `qrcode`, `html5-qrcode` | Clean UI icons, downloadable PNG QR generation, live camera/image QR scanning |
| **Interactive Map** | Leaflet.js + `react-leaflet` + OpenStreetMap tiles | Zero-API-key interactive map with thick lane polylines, pulsing pins, and popups |
| **Backend** | Express 4 (`tsx server.ts` in dev, `node server.ts` in prod) | REST API, RBAC enforcement, SSE live streaming, background expiry sweeps |
| **Operational DB** | Node 22 built-in `node:sqlite` (`data/gullypass.db`, WAL mode) | Captains, OTP challenges, sessions, bookings, penalties, 7-day parking records, audit logs |
| **Live State Store** | Atomic JSON file (`data/gullypass-store.json`) | Fast live occupancy state, active 60-min check-ins, event feed, parity override, reward claims |
| **Real-Time Sync** | Server-Sent Events (`GET /api/stream`) | Instant push updates to all open screens without manual page refresh |
| **Phone Auth OTP** | Firebase Authentication (Client SDK) + `firebase-admin` (stateless ID token verification) | Live SMS OTP login for registered Captains (project `gen-lang-client-0507443443`), with Preview OTP fallback |
| **i18n** | Custom React Context (`src/i18n/`) | Full English, हिन्दी, and मराठी translations persisted in `localStorage` |

### High-Level Architecture

```text
┌─────────────────────────── Browser Clients ───────────────────────────┐
│  Driver (/)   Captain (/captain, /captain/login)   Admin (/admin)     │
│  Demo Split-Screen (/demo)                                            │
│  • React + Leaflet (OpenStreetMap)    • QR Generator / Scanner        │
│  • EN / हिन्दी / मराठी i18n           • Firebase Phone Auth (SMS OTP) │
└──────────────────┬─────────────────────────────┬──────────────────────┘
                   │ REST API (JSON / Bearer)    │ SSE (GET /api/stream)
                   ▼                             ▲
┌───────────────────────────────────────────────────────────────────────┐
│                       Express Server (server.ts)                      │
│  • Occupancy & Confidence Engine     • Booking Overlap & Parity Check │
│  • QR Hash Verification & Penalties  • 30s Expiry & 7-Day Purge Sweep │
│  • Firebase Admin ID Token Verifier  • WhatsApp Lookup Endpoint       │
└──────────────┬──────────────────────────────────────┬─────────────────┘
               ▼                                      ▼
┌──────────────────────────────┐     ┌──────────────────────────────────┐
│  SQLite (data/gullypass.db)  │     │ JSON (data/gullypass-store.json) │
│  • captains / sessions / otp │     │ • 8 seeded lane states           │
│  • bookings / penalties      │     │ • active 60m check-ins           │
│  • parking_records (7 days)  │     │ • live event feed & rewards      │
│  • audit_logs / admin_auth   │     │ • Odd/Even parity override       │
└──────────────────────────────┘     └──────────────────────────────────┘
```

> **Note on Firebase Firestore:** Firebase is provisioned for project `gen-lang-client-0507443443` (`asia-southeast1`) primarily to power **Phone Auth SMS OTP** verification. `firestore.rules` is deployed with a **strict default-deny policy** (`allow read, write: if false;`) because operational records are stored server-side in SQLite behind Express RBAC. Review and update `firestore.rules` before ever storing client-accessible data directly in Firestore.

---

## 3. How Users Track Parking Locations

GullyPass tracks **parking lane availability in real time** through a digital-twin map and live data pipeline. *(Note: GullyPass intentionally does not use physical ground sensors or continuous GPS tracking of individual vehicles; instead, availability is computed from verified Captain reports, active driver check-ins, time-of-day demand priors, and Odd/Even rules, then handed off to Google Maps for turn-by-turn navigation.)*

### Step 1: Filter by Area and Vehicle Type
On the Driver screen (`/`), users select:
- **Area**: `Sitabuldi`, `Dharampeth`, `Sadar`, or `All Areas`
- **Vehicle Type**: **Two-Wheeler (`2W`)** or **Four-Wheeler (`4W`)**

The app immediately highlights a **Best Recommended Lane** card, updates the lane list, and filters all markers on the map to show open counts for the selected vehicle type (e.g., `2W: 12` or `4W: 6`).

### Step 2: Explore the Interactive Map (`NagpurMap`)
- Built with **Leaflet.js + OpenStreetMap** (centered on **Sitabuldi** at `[21.1458, 79.0882]`, zoom `16`).
- **Quick-Jump Buttons** in the top-left smoothly pan (`flyTo`) between:
  - **Sitabuldi** (`[21.1458, 79.0882]`)
  - **Dharampeth** (`[21.1422, 79.0600]`)
  - **Sadar** (`[21.1605, 79.0806]`)
- **Color-Coded Lane Polylines**: Each side lane is drawn as a thick, high-contrast stretch directly on the street with a floating bottom-left legend:
  - **Emerald Green (`#10B981`)**: High availability (`GREEN` — likely free)
  - **Amber (`#F59E0B`)**: Filling fast (`YELLOW`)
  - **Crimson Red (`#EF4444`)**: Full (`RED`)
  - **Slate Gray Dashed (`#64748B`)**: Closed today under the active **Odd/Even** rule (`DISABLED`)
- **Pulsing Free-Space Markers**: Every open lane (`GREEN` or `YELLOW`) displays a custom HTML `L.divIcon` pulsing pill showing live available spaces (`"12 FREE"`, `"2W: 14"`, etc.). Full and closed lanes show static `FULL` or `CLOSED` badges.

### Step 3: Inspect Live Confidence & Legality in the Popup
Clicking any lane polyline or pulsing marker opens a popup card showing:
- **Lane Name**, **Area**, and **Walking Time** to the main road (e.g., `2 min walk`)
- **Status Badge** (`GREEN`, `YELLOW`, `RED`, or `Closed (Rule)`)
- **Odd/Even Legality Badge** (`Legal today` or `Restricted`)
- **Vehicle Type & Exact Free Spots** (`2W` / `4W`)
- **Freshness & Confidence Score** (e.g., `Updated 4m ago · 92%`)

### Step 4: How Live Availability & Confidence Are Calculated
Every lane state is calculated dynamically in `src/lib/occupancy.ts`:

```text
Occupancy Score =
    0.58 × CaptainReport × exp(-0.012 × minutesSinceLastUpdate)
  + 0.27 × (ActiveCheckIns / Capacity)
  + 0.15 × TimeOfDayPrior × (1 - 0.45 × exp(-0.012 × minutesSinceLastUpdate))
  + ActiveCheckInBoost
```

- **Captain Report Signal**: `EMPTY` = `0.14`, `HALF` = `0.56`, `FULL` = `0.94`.
- **Exponential Time Decay**: `λ = 0.012` per minute (~58-minute half-life). As a Captain's report gets older, the system gradually leans more on the time-of-day prior and active driver check-ins.
- **Nagpur Time-of-Day Prior**:
  - `11:00–14:00` (Midday market rush): `0.68`
  - `17:00–21:00` (Evening shopping peak): `0.78`
  - `09:00–11:00`: `0.44`
  - `14:00–17:00`: `0.52`
  - Overnight / early morning: `0.22`
- **Confidence Score (`35%–98%`)**: Starts high after a fresh Captain report and decays smoothly over time, with a small boost (`+2%` per active check-in, up to `+6%`) when drivers actively check in.
- **Best-Lane Ranking**: Scores eligible legal lanes using:
  `score = (freeSpots × 0.9) + (confidence × 0.08) + (isGreen ? 3 : 0) - distancePenalty`
  *(uses Haversine distance when coordinates are supplied via WhatsApp, or `walkMinutes × 0.6` otherwise).*

### Step 5: Navigate, Check In, or Reserve
From the map popup or lane card, the driver can take three actions:
1. **Open in Maps** — Deep links directly to Google Maps turn-by-turn directions (`https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>`).
2. **I Parked Here** — Records an immediate check-in (`POST /api/checkin`), decrements the free-spot marker live on every screen, and starts a **60-minute auto-release countdown** (drivers can also manually check out early).
3. **Reserve Slot** — Opens the custom date/time/duration booking modal to lock in a future or immediate slot and generate a unique **QR Parking Pass**.

### Step 6: Track Parking via WhatsApp Lookup (`POST /api/whatsapp`)
Drivers without browsing the map can query the webhook endpoint with messages like `"PARK 2W"` or `"PARK 4W"` (plus optional `{ lat, lng }` coordinates). It finds the nearest legal lane using Haversine distance, logs a `WHATSAPP` event, and replies with:
- Effective Odd/Even day status
- Nearest lane name & area
- Open spots, walking time, and distance in meters
- Lane status & confidence percentage
- Direct Google Maps navigation link

### Step 7: Real-Time Updates Without Refreshing
The server maintains a persistent **Server-Sent Events (`GET /api/stream`)** connection to all clients. Whenever:
- a **Lane Captain** updates a lane (`EMPTY` / `HALF` / `FULL`),
- a **Driver** checks in, checks out, reserves, cancels, or pays a penalty,
- the **30-second background sweep** expires a 60-minute check-in or booking, or
- an **Admin** toggles the **Odd/Even** day rule,

the updated snapshot is broadcast immediately to every open map, KPI card, and activity feed without reloading the page.

---

## 4. Roles & End-to-End Workflows

### 1. Driver View (`/`)
- Choose language (`EN` / `हिं` / `मरा`) from the top navigation bar.
- Filter by Nagpur area and `2W`/`4W` vehicle type.
- Track open spaces on the live Leaflet map or ranked lane cards.
- One-tap **Open in Maps**, **I Parked Here** (60-minute pass), or **Reserve Slot** (custom date, start time, duration, live ₹ calculation).
- View **My Bookings** history with live remaining time, status badges, downloadable **QR Pass PNG**, copyable token, `I've Arrived`, `Complete Parking`, `Cancel Booking`, and outstanding **Penalty Payment** controls.

### 2. Lane Captain View (`/captain/login` & `/captain`)
- **Registration**: New captains register with full name, 10-digit Indian mobile number, assigned side lane, shift, last 4 digits of ID proof, address, emergency contact, and telecom operator (`Jio`/`Airtel`/`Vi`/`BSNL`).
- **OTP Login (Registered Numbers Only)**:
  - Pre-checks registration via `GET /api/captain/mobile-check`.
  - **Firebase SMS OTP mode**: Sends real SMS via `RecaptchaVerifier` + `signInWithPhoneNumber`, then exchanges the Firebase ID token at `POST /api/captain/auth/firebase` for a Captain session.
  - **Preview OTP (Demo) mode**: Toggleable fallback using server-generated 6-digit scrypt-hashed OTPs (`POST /api/captain/otp/send` & `/verify`).
- **Assigned-Lane Console** (strictly locked to the Captain's assigned lane):
  - 1-tap lane occupancy reporting (`EMPTY` / `HALF` / `FULL`) with optional note.
  - Availability toggle (`ON_DUTY`, `ON_BREAK`, `OFF_DUTY`).
  - **QR Scanner** (`html5-qrcode`): Live camera scan, image upload fallback, or manual token entry to verify, **Approve**, **Start Parking**, **Complete**, or **Reject** driver bookings. Flags expired/overstay unpaid penalties immediately.
  - **Lane Bookings** tab showing reservations for their lane only.
  - **7-Day History** log and **Weekly Reward Tracker** (target: 14 updates/week, ₹50 recharge claim).

### 3. Traffic Police / Admin Console (`/admin`)
- Protected by an **Admin passcode gate** (first-run setup prompts for a minimum 6-character passcode unless `ADMIN_PASSCODE` env var is set; session tokens stay strictly in memory).
- **Live Operations & KPIs**: Total legal capacity, active check-ins, utilization %, average confidence, open/full/closed lane counts, live map, and event feed.
- **Odd/Even Parity Toggle**: Switch between `AUTO` (calendar day), `ODD`, or `EVEN` to immediately enable/disable alternate-day lanes across all views.
- **Captains Management**: Search, filter, add, edit, reassign lanes/shifts, and activate/deactivate captains (deactivation immediately revokes their active sessions).
- **Bookings & Penalties**: Inspect all reservations, view unpaid/paid/waived penalties, **Waive Penalty**, or **Simulate Expiry** (useful for live demos).
- **Audit Log**: Chronological record of security, registration, QR verification, parity, and penalty actions.
- **Demo Reset**: Resets lane baseline JSON state while preserving SQLite captains, bookings, and audit logs.

### 4. Split-Screen Demo View (`/demo`)
- Side-by-side view combining live Driver map, Captain controls, and Admin overview so judges/viewers can watch SSE updates propagate instantaneously across roles.

---

## 5. Multilingual Support (i18n)

- Supported languages: **English (`en`)**, **Hindi (`hi` — हिन्दी)**, and **Marathi (`mr` — मराठी)**.
- Implemented via a structured React Context in `src/i18n/` (`en.ts`, `hi.ts`, `mr.ts`, `index.tsx`).
- Language selector is always accessible in the top navigation bar.
- User preference is persisted in `localStorage` under `gullypass_locale_v1`.
- Covers navigation, buttons, forms, map popups, legend labels, booking details, QR scanner screens, Firebase OTP messages, penalty notices, notifications, and error messages.

---

## 6. Booking Lifecycle, QR Codes & Penalty Engine

### Booking Status Flow

```text
CONFIRMED
   ├── (within 15m of start / Driver clicks "I've Arrived") ──► AWAITING_VERIFICATION
   ├── (Driver cancels) ───────────────────────────────────────► CANCELLED
   ├── (Past endTime + 5m grace, unused) ──────────────────────► EXPIRED  (+ flat no-show penalty)
   └── (Captain scans QR)
         ├── Reject ───────────────────────────────────────────► REJECTED
         └── Approve ──────────────────────────────────────────► APPROVED
                                                                   ├── Start ──► ACTIVE
                                                                   └── Complete (or auto-complete past endTime + 5m)
                                                                         └──► COMPLETED (+ overstay penalty if late)
```

### Unique QR Pass Design
- Every confirmed booking generates a cryptographically random token (`PK-<base64url>`).
- **Privacy by design**: The QR payload contains only the booking verification token — never personal phone numbers or ID details.
- **Server-side hashing**: SQLite stores only the **SHA-256 hash** (`qr_token_hash`) and a short 6-character preview; the raw token is returned once at creation and kept client-side in `localStorage` (`gullypass_driver_bookings_v1`) solely so the booking owner can view or download their PNG pass.
- **Replay & Cross-Lane Protection**:
  - Approving an already-used QR returns `409 Conflict`.
  - Scanning a QR assigned to a different Captain's lane returns `403 Forbidden` and logs `QR_WRONG_LANE`.

### Tariff & Penalty Schedule (`src/lib/bookings.ts`)

| Rule | Two-Wheeler (`2W`) | Four-Wheeler (`4W`) |
| --- | --- | --- |
| **Booking Duration Limits** | 30 min – 12 hours | 30 min – 12 hours |
| **Standard Parking Tariff** | **₹5** per 30-min block (₹10/hr) | **₹15** per 30-min block (₹30/hr) |
| **Grace Period After `endTime`** | 5 minutes | 5 minutes |
| **Expired / No-Show QR Penalty** (flat fee after grace period) | **₹20** | **₹50** |
| **Overstay Base Penalty** (past `endTime + 5m`) | **₹10** | **₹25** |
| **Overstay Per-30m Rate** (rounded up per block) | **₹15 / 30 min** | **₹40 / 30 min** |

- **Enforcement**: If a driver (matched by mobile number or canonicalized vehicle plate) has any `UNPAID` penalty, `POST /api/bookings` blocks new reservations with **HTTP `402 Payment Required`** until the penalty is **Paid** by the driver or **Waived** by Admin.
- **Canonical Plate Overlap Check**: Vehicle plates are normalized (removing spaces/hyphens, uppercased) so `MH-31-AB-1234` and `MH31AB1234` cannot create overlapping reservations at the same lane.

---

## 7. Data Storage & 7-Day Retention

### SQLite Database (`data/gullypass.db`)
Managed by `src/lib/db.ts` (WAL mode, foreign keys enabled):

| Table | Purpose |
| --- | --- |
| `captains` | Registered Lane Captains, masked/contact info, assigned lane, shift, active & availability flags |
| `otp_challenges` | Scrypt-hashed 6-digit OTPs (5-min TTL, 30s resend cooldown, max 5 attempts) |
| `captain_sessions` | SHA-256 hashed Bearer session tokens (24-hour TTL) |
| `admin_credentials` | Single-row scrypt-hashed Admin passcode (overridden by `ADMIN_PASSCODE` env var if set) |
| `admin_sessions` | SHA-256 hashed Admin Bearer session tokens (24-hour TTL) |
| `bookings` | Reservations, SHA-256 QR token hash, status lifecycle, Captain verification, penalty columns |
| `parking_records` | Operational log (`REPORT`, `CHECKIN`, `CHECKOUT`, `AUTO_EXPIRE`) — **auto-purged after 7 days** |
| `audit_logs` | Security and operational audit trail across `DRIVER`, `CAPTAIN`, `ADMIN`, and `SYSTEM` actors |

### Background Sweeps (Every 30 Seconds)
1. **Check-in Expiry**: Auto-releases active 60-minute `I Parked Here` check-ins and records `AUTO_EXPIRE`.
2. **Booking Transitions & Penalties**: Moves upcoming bookings (≤15m) to `AWAITING_VERIFICATION`, expires unverified QR passes past `endTime + 5m` with no-show penalties, and auto-completes overdue `APPROVED`/`ACTIVE` bookings with overstay penalties.
3. **Retention Purge**: Deletes `parking_records` older than **7 days**, expired OTP challenges (>1 hour past expiry), and expired Captain/Admin sessions.

---

## 8. API Endpoint Summary

| Group | Method & Path | Auth | Purpose |
| --- | --- | --- | --- |
| **Live State** | `GET /api/stream` | Public | Real-time SSE stream of full lane snapshot |
| | `GET /api/state` | Public | Snapshot JSON (lanes, KPIs, parity, check-ins, events) |
| | `GET /api/lanes?area=` | Public | Filter computed lane list by area |
| **Operations** | `POST /api/report` | Captain | Update assigned lane status (`EMPTY`/`HALF`/`FULL`) |
| | `POST /api/checkin` | Public | Start 60-minute passive driver check-in |
| | `POST /api/checkout` | Public | Release active check-in spot immediately |
| | `POST /api/whatsapp` | Public | Nearest legal lane lookup + Google Maps link |
| **Bookings** | `GET /api/bookings/availability` | Public | Check slot capacity, parity legality, and ₹ charge |
| | `POST /api/bookings` | Public | Create reservation (blocks with `402` if unpaid penalty) |
| | `POST /api/bookings/lookup` | QR Token | Refresh driver's own bookings using `{ id, qrToken }` |
| | `POST /api/bookings/:id/arrive` | QR Token | Mark driver arrived (`AWAITING_VERIFICATION`) |
| | `POST /api/bookings/:id/cancel` | QR Token | Cancel reservation and release slot |
| | `POST /api/bookings/:id/complete` | QR/Captain/Admin | Complete parking and apply overstay penalty if late |
| | `POST /api/bookings/:id/pay-penalty` | QR Token | Mark unpaid expiry/overstay penalty as `PAID` |
| **Captain Auth & QR** | `POST /api/captain/register` | Public | Register a new Lane Captain |
| | `GET /api/captain/mobile-check` | Public | Pre-check if mobile is registered & active |
| | `POST /api/captain/auth/firebase` | Public | Exchange Firebase Phone Auth ID token for session |
| | `POST /api/captain/otp/send` | Public | Send 6-digit OTP (SMS webhook or preview fallback) |
| | `POST /api/captain/otp/verify` | Public | Verify OTP and issue 24h Bearer session |
| | `GET /api/captain/me` | Captain | Current Captain profile (masked mobile) |
| | `POST /api/captain/logout` | Captain | Revoke session token |
| | `POST /api/captain/availability` | Captain | Set `ON_DUTY` / `ON_BREAK` / `OFF_DUTY` |
| | `GET /api/captain/bookings` | Captain | List bookings for assigned lane only |
| | `POST /api/captain/qr/verify` | Captain | Validate QR token, lane scope, and penalty warnings |
| | `POST /api/captain/qr/approve` | Captain | Approve booking (replay-safe) |
| | `POST /api/captain/qr/start` | Captain | Transition `APPROVED` → `ACTIVE` |
| | `POST /api/captain/qr/reject` | Captain | Reject booking with reason |
| | `POST /api/admin/claim` | Captain | Record weekly ₹50 recharge claim |
| **Records** | `GET /api/parking-records` | Captain / Admin | 7-day parking records (lane-scoped for Captains) |
| **Admin** | `GET /api/admin/auth/status` | Public | Check if Admin passcode is configured/authenticated |
| | `POST /api/admin/auth/setup` | Public (1st run) | Set initial Admin passcode (min 6 chars) |
| | `POST /api/admin/auth/login` | Public | Sign in to Admin session |
| | `POST /api/admin/auth/logout` | Admin | Revoke Admin session |
| | `GET/POST /api/admin/captains` | Admin | List or add Captains |
| | `PATCH /api/admin/captains/:id` | Admin | Edit, reassign, or activate/deactivate Captain |
| | `GET /api/admin/bookings` | Admin | List all bookings across all lanes |
| | `POST /api/admin/bookings/:id/waive-penalty` | Admin | Waive an unpaid penalty |
| | `POST /api/admin/bookings/:id/simulate-expiry` | Admin | Force overdue expiry to demonstrate penalty flow |
| | `GET /api/admin/audit-logs` | Admin | View audit trail |
| | `POST /api/admin/parity` | Admin | Set Odd/Even override (`AUTO`/`ODD`/`EVEN`) |
| | `POST /api/admin/reset` | Admin | Reset live JSON lane baseline (preserves SQLite) |

---

## 9. Security Safeguards

- **Memory-Only Privilege Tokens**: Captain and Admin Bearer tokens are kept strictly in React state (never written to `localStorage`).
- **Role & Lane Enforcement**: Captains can only report status, view records, and scan/approve QR codes for their own `assignedLaneId`. Deactivating a Captain deletes all their sessions immediately.
- **Hashed Secrets**: OTPs and Admin passcodes use `scrypt` with random salts and `timingSafeEqual`; session tokens and QR verification tokens are stored as SHA-256 hashes.
- **Input Masking & Hygiene**: API responses mask mobile and emergency contact numbers (`XXXXXX1234`), sanitize string lengths, and reject non-Indian mobile formats.
- **Auditability**: Registration, login, lane updates, QR scans (including invalid and wrong-lane attempts), parity switches, and penalty events are logged in `audit_logs`.

---

## 10. Pre-Seeded Nagpur Lanes & Demo Accounts

### 8 Seeded Side Lanes (`src/lib/seedData.ts`)

| Lane ID | Name | Area | Center (`lat, lng`) | 2W / 4W Cap. | Walk | Odd/Even Rule | Initial Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `variety-square-2` | Variety Square Side Lane 2 | Sitabuldi | `21.1453, 79.0879` | 16 / 10 | 2 min | All days (curb flips) | `EMPTY` |
| `central-bazaar-service` | Central Bazaar Rd Service Lane | Sitabuldi | `21.1451, 79.0891` | 14 / 8 | 3 min | Even dates only | `HALF` |
| `modi-no3-spur` | Modi No. 3 Market Spur | Sitabuldi | `21.1465, 79.0883` | 20 / 6 | 4 min | Odd dates only | `EMPTY` |
| `dharampeth-whc-1` | West High Court Side Lane 1 | Dharampeth | `21.1426, 79.0597` | 18 / 12 | 2 min | Even dates only | `EMPTY` |
| `zenda-chowk-alley` | Zenda Chowk Inner Alley | Dharampeth | `21.1413, 79.0602` | 15 / 8 | 3 min | Odd dates only | `HALF` |
| `gokulpeth-pocket` | Gokulpeth Link Pocket | Dharampeth | `21.1428, 79.0616` | 12 / 9 | 5 min | All days | `FULL` |
| `residency-rd-north` | Residency Rd North Pocket | Sadar | `21.1611, 79.0805` | 20 / 10 | 2 min | Even dates only | `EMPTY` |
| `mount-rd-backlane` | Mount Rd Commercial Backlane | Sadar | `21.1597, 79.0808` | 16 / 12 | 3 min | All days | `HALF` |

### Pre-Seeded Lane Captains (`src/lib/db.ts`)

| Name | Mobile Number | Badge ID | Assigned Area / Lane | Shift |
| --- | --- | --- | --- | --- |
| Rajesh Deshmukh | `9822100001` | `GP-NGP-101` | Sitabuldi — Variety Square Side Lane 2 | Morning (7am–2pm) |
| Suresh Kamble | `9822100002` | `GP-NGP-102` | Dharampeth — West High Court Side Lane 1 | Evening (2pm–9pm) |

---

## 11. Firebase Phone Auth & Environment Setup

### Optional Environment Variables
- `ADMIN_PASSCODE`: Overrides the first-run SQLite Admin setup passcode.
- `SMS_WEBHOOK_URL` / `SMS_API_KEY`: Optional external SMS gateway for the non-Firebase OTP fallback.
- `PORT`: Server port (default `3000`).

### Enabling Live SMS OTP in Firebase Console
1. Open the Firebase Console for project **`gen-lang-client-0507443443`**.
2. Navigate to **Authentication → Sign-in method** and enable **Phone**.
3. Under **Authentication → Settings → Authorized domains**, add both hosting domains (and `localhost` for local testing):
   - `ais-dev-oeww3pg7z4arpgfhsditoy-1046842006345.asia-east1.run.app`
   - `ais-pre-oeww3pg7z4arpgfhsditoy-1046842006345.asia-east1.run.app`
4. *(Optional for testing without SMS credits)* Add test phone numbers such as `+919822100001` with a fixed 6-digit verification code in Firebase Console.

> **Demo Notes:** Payment settlement (`PAID` on booking creation / penalty payment), WhatsApp messaging (HTTP webhook API rather than a live Meta business number), and the optional Preview OTP fallback are simulated for out-of-the-box demo readiness. Connect a payment gateway (e.g., Razorpay/UPI) and WhatsApp Business API webhook when deploying for public production use.

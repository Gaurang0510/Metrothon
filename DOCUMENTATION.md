# GullyPass / ParkEase Nagpur — Project Documentation

> **Live Production Deployment:** https://gullypass-nagpur.vercel.app  
> **Repository:** `Gaurang0510/Metrothon` (`main`)

---

## 1. Project Overview

**GullyPass / ParkEase Nagpur** is a **zero-hardware, digital-twin micro-parking platform** built for busy market districts in Nagpur: **Sitabuldi**, **Dharampeth**, and **Sadar**.

Instead of installing expensive ground sensors, cameras, or automated booms on crowded side lanes, the platform combines:
- **1-tap Lane Captain reports** (`EMPTY`, `HALF`, `FULL`) submitted by authorized curb watchmen/captains,
- **Crowd-sourced Driver check-ins** (`I Parked Here` with automatic 60-minute release),
- **Time-of-day demand priors** modeled for Nagpur market rush hours, and
- **Alternate-day Odd/Even parking rules** enforced dynamically across every lane.

The result is a real-time digital-twin map showing drivers where parking is **open**, **filling fast**, **full**, or **closed by Odd/Even rule** — paired with time-slot reservations, unique QR passes, Captain QR scanning, expiry/overstay penalties, multilingual UI (**English, Hindi, Marathi**), dark/light frosted glassmorphism UI, role-based onboarding tours, and a Traffic Police / Admin command center.

---

## 2. Tech Stack & Project Structure

| Layer | Technology | Purpose |
| --- | --- | --- |
| **Frontend** | React 19, Vite 8, TypeScript, Tailwind CSS v4, React Router 7 | Responsive web app across Driver (`/`), Captain (`/captain`), Admin (`/admin`), and Demo (`/demo`) |
| **Design System** | Custom ParkEase UI (`client/src/components/ui/`), `ThemeContext` | Dark & light frosted glassmorphism, `BentoGrid`, `Calendar`, `Drawer`, `Stepper`, `ConfirmDialog`, `StatusPill` |
| **Onboarding & Help** | `OnboardingContext`, `OnboardingTour`, `HelpModal` | Interactive role-based guided tours and contextual help |
| **Icons & QR** | `lucide-react`, `qrcode`, `html5-qrcode` | Clean UI icons, downloadable PNG QR passes, live camera/image QR scanning |
| **Interactive Map** | Leaflet.js + `react-leaflet` + OpenStreetMap tiles | Zero-API-key interactive map with thick lane polylines, pulsing markers, and popups |
| **Backend API** | Express 4 (`server/src/index.ts`) | REST API, RBAC enforcement, SSE stream (local), serverless adapter (`api/index.ts` on Vercel) |
| **Database** | **Supabase Postgres 17** (`@supabase/supabase-js` in `server/src/db.ts`) | 14 tables with Row Level Security (RLS) enabled; replaces local SQLite & JSON |
| **Real-Time Sync** | SSE (`GET /api/stream`) + automatic `5s` polling fallback | Instant SSE push locally; seamless `/api/state` polling on Vercel serverless |
| **Phone Auth OTP** | Firebase Authentication (Client SDK) + `firebase-admin` / `jose` JWKS | SMS sign-in for approved Captains. OTP previews require explicit demo mode |
| **Hosting** | **Vercel** (`vercel.json` + `api/index.ts`) | Static Vite SPA (`client/dist`) + Node.js Express Serverless Function (`/api/*`) |
| **i18n** | Custom React Context (`client/src/i18n/`) | Full English, हिन्दी, and मराठी translations persisted in `localStorage` |

### Repository Layout

```text
Metrothon/
├── api/
│   └── index.ts                 # Vercel Node.js serverless handler wrapping Express
├── client/                      # React 19 + Vite 8 frontend
│   ├── src/
│   │   ├── components/          # NagpurMap, ReserveSlotModal, CaptainQrScanner, TopNav, ui/*
│   │   ├── context/             # GullyPassContext, ThemeContext, OnboardingContext
│   │   ├── i18n/                # en.ts, hi.ts, mr.ts
│   │   ├── lib/                 # firebase.ts
│   │   └── pages/               # DriverPage, CaptainPage, CaptainLoginPage, AdminPage, DemoPage
│   └── vite.config.ts
├── server/                      # Express API & Supabase Postgres data layer
│   └── src/
│       ├── index.ts             # Express app factory (getExpressApp) & all API routes
│       ├── db.ts                # Async GullyPassDB backed by Supabase Postgres
│       └── supabase.ts          # Server-only Supabase admin client
├── shared/                      # Shared TypeScript types, occupancy, booking & seed logic
│   ├── types.ts
│   ├── occupancy.ts
│   ├── bookings.ts
│   └── seedData.ts
├── supabase/
│   ├── config.jsonc
│   └── migrations/
│       ├── 20261219061627_init_gullypass_schema.sql
│       └── 20261224090000_phase1_security.sql
├── scripts/
│   └── dev.mjs                  # Unified local dev launcher (Vite + Express)
├── vercel.json                  # Vercel build, function bundling & SPA/API rewrites
└── package.json
```

### High-Level Architecture

```text
┌─────────────────────────── Browser Clients ───────────────────────────┐
│  Driver (/)   Captain (/captain, /captain/login)   Admin (/admin)     │
│  Demo Split-Screen (/demo)                                            │
│  • React + Leaflet (OpenStreetMap)    • QR Generator / Scanner        │
│  • EN / हिन्दी / मराठी i18n           • Dark/Light Glassmorphism UI   │
│  • Firebase Phone Auth (SMS OTP)      • SSE (local) / 5s Poll (Vercel)│
└──────────────────┬─────────────────────────────┬──────────────────────┘
                   │ REST API (JSON / Bearer)    │ SSE / Polling
                   ▼                             ▲
┌───────────────────────────────────────────────────────────────────────┐
│              Express Server (server/src/index.ts + api/index.ts)      │
│  • Occupancy & Confidence Engine     • Booking Overlap & Parity Check │
│  • QR Hash Verification & Penalties  • Stale Check-in & Booking Sweep │
│  • Firebase / Jose Token Verifier    • WhatsApp Lookup Endpoint       │
└──────────────────────────────────┬────────────────────────────────────┘
                                   │ HTTPS (@supabase/supabase-js, Secret Key)
                                   ▼
┌───────────────────────────────────────────────────────────────────────┐
│            Supabase Postgres 17 (Project: amwiroofowqszornbhmf)       │
│  • Live State: lanes, check_ins, system_events, app_settings,         │
│                reward_claims                                          │
│  • Operations: captains, otp_challenges, captain_sessions,            │
│                admin_credentials, admin_sessions, bookings,           │
│                parking_records, audit_logs                            │
│  • RLS enabled on all 14 tables (anon & authenticated revoked)        │
└───────────────────────────────────────────────────────────────────────┘
```

> **Note on Firebase Firestore:** Firebase (`gen-lang-client-0507443443`) is used solely for **Phone Auth SMS OTP** verification. `firestore.rules` is deployed with `allow read, write: if false;` because all application data lives in **Supabase Postgres** behind Express RBAC.

---

## 3. How Users Track Parking Locations

GullyPass tracks **parking lane availability in real time** through a digital-twin map and live data pipeline without physical ground sensors.

### Step 1: Filter by Area & Vehicle Type
On the Driver screen (`/`), users select:
- **Area**: `Sitabuldi`, `Dharampeth`, `Sadar`, or `All Areas`
- **Vehicle Type**: **Two-Wheeler (`2W`)** or **Four-Wheeler (`4W`)**

The app highlights the **Best Recommended Lane**, updates the Bento Grid KPIs and Odd/Even Calendar, and filters map markers to show open counts for the selected vehicle type.

### Step 2: Explore the Interactive Map (`NagpurMap`)
- Built with **Leaflet.js + OpenStreetMap** (centered on **Sitabuldi** at `[21.1458, 79.0882]`, zoom `16`).
- **Quick-Jump Buttons**: `Sitabuldi` (`[21.1458, 79.0882]`), `Dharampeth` (`[21.1422, 79.0600]`), `Sadar` (`[21.1605, 79.0806]`).
- **Color-Coded Lane Polylines**:
  - **Emerald Green (`#10B981`)**: `GREEN` — high availability
  - **Amber (`#F59E0B`)**: `YELLOW` — filling fast
  - **Crimson Red (`#EF4444`)**: `RED` — full
  - **Slate Gray Dashed (`#64748B`)**: `DISABLED` — closed today under the active **Odd/Even** rule
- **Pulsing Free-Space Markers**: Open lanes display pulsing `L.divIcon` pills with live spot counts; full/closed lanes show static `FULL` or `CLOSED` badges.

### Step 3: How Live Availability & Confidence Are Calculated (`shared/occupancy.ts`)

```text
Occupancy Score =
    0.58 × CaptainReport × exp(-0.012 × minutesSinceLastUpdate)
  + 0.27 × (ActiveCheckIns / Capacity)
  + 0.15 × TimeOfDayPrior × (1 - 0.45 × exp(-0.012 × minutesSinceLastUpdate))
  + ActiveCheckInBoost
```

- **Captain Report Signal**: `EMPTY` = `0.14`, `HALF` = `0.56`, `FULL` = `0.94`.
- **Exponential Time Decay**: `λ = 0.012` per minute (~58-minute half-life).
- **Nagpur Time-of-Day Prior**:
  - `11:00–14:00` (Midday market rush): `0.68`
  - `17:00–21:00` (Evening shopping peak): `0.78`
  - `09:00–11:00`: `0.44` | `14:00–17:00`: `0.52` | Overnight: `0.22`
- **Confidence Score (`35%–98%`)**: Decays smoothly with report age and boosts (`+2%` per active check-in, up to `+6%`).
- **Best-Lane Ranking**:
  `score = (freeSpots × 0.9) + (confidence × 0.08) + (isGreen ? 3 : 0) - distancePenalty`

### Step 4: Navigate, Check In, Reserve, or Query via WhatsApp
- **Open in Maps**: Deep-links to Google Maps turn-by-turn directions.
- **I Parked Here (`POST /api/checkin`)**: Starts a 60-minute passive pass and decrements free spots live.
- **Reserve Slot (`POST /api/bookings`)**: Stepper-guided booking modal (`ReserveSlotModal`) with date/time/duration picker, live ₹ calculation, and unique **QR Parking Pass**.
- **WhatsApp Lookup (`POST /api/whatsapp`)**: Accepts `"PARK 2W"` / `"PARK 4W"` (+ optional `{ lat, lng }`) and returns the nearest legal lane, open spots, confidence, and Google Maps link.

---

## 4. Roles & End-to-End Workflows

1. **Driver View (`/`)**: Area/vehicle filters, live Leaflet map, Bento Grid KPIs, Odd/Even calendar, lane details drawer, 60m check-in, slot reservation with QR Pass PNG, and **My Bookings** (arrival, completion, cancellation, penalty payment).
2. **Lane Captain View (`/captain/login`, `/captain`)**:
   - Self-registration starts a pending application. An admin must select **Approve** in the Captains tab before the Captain can sign in via Firebase or the SMS gateway. Admin-created accounts start approved.
   - Strictly scoped to `assignedLaneId`: 1-tap `EMPTY` / `HALF` / `FULL` reporting, availability toggle (`ON_DUTY` / `ON_BREAK` / `OFF_DUTY`), **QR Scanner** (`html5-qrcode` camera + image upload + manual token) to verify/approve/start/reject/complete bookings, 7-day lane history, and weekly ₹50 reward tracker.
3. **Traffic Police / Admin Console (`/admin`)**:
   - Production and Vercel require `ADMIN_PASSCODE`. First-run setup is available in local development without a configured passcode.
   - Live KPIs, global **Odd/Even Parity Toggle** (`AUTO` / `ODD` / `EVEN`), Captain management (add, edit, reassign, activate/deactivate), Booking & Penalty management (waive or simulate expiry), Audit Log, and Demo Reset.
4. **Split-Screen Demo (`/demo`)**: Side-by-side Driver, Captain, and Admin views for live demonstrations.

---

## 5. Booking Lifecycle, QR Codes & Penalty Engine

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

### Tariff & Penalty Schedule (`shared/bookings.ts`)

| Rule | Two-Wheeler (`2W`) | Four-Wheeler (`4W`) |
| --- | --- | --- |
| **Booking Duration Limits** | 30 min – 12 hours | 30 min – 12 hours |
| **Standard Parking Tariff** | **₹5** per 30-min block (₹10/hr) | **₹15** per 30-min block (₹30/hr) |
| **Grace Period After `endTime`** | 5 minutes | 5 minutes |
| **Expired / No-Show QR Penalty** | **₹20** | **₹50** |
| **Overstay Base Penalty** | **₹10** | **₹25** |
| **Overstay Per-30m Rate** | **₹15 / 30 min** | **₹40 / 30 min** |

- **Unpaid Penalty Lock**: Any `UNPAID` penalty blocks new bookings (`HTTP 402`) until paid by the driver or waived by Admin.
- **Canonical Plate Overlap Check**: Vehicle plates are normalized (`MH-31-AB-1234` → `MH31AB1234`) to prevent duplicate overlapping bookings.

---

## 6. Database Schema (Supabase Postgres)

Defined in `supabase/migrations/` with **Row Level Security enabled** on all 14 tables and `anon`/`authenticated` privileges revoked (all access goes through the Express backend using `SUPABASE_SECRET_KEY`):

| Table | Purpose |
| --- | --- |
| `public.lanes` | 8 Nagpur side lanes, coordinates, capacities, Odd/Even rules, latest Captain status |
| `public.check_ins` | Active 60-minute check-ins and SHA-256 checkout token hashes |
| `public.system_events` | Latest 80 events explicitly marked public. Older unreviewed messages remain private |
| `public.app_settings` | Global `parity_override` (`AUTO`/`ODD`/`EVEN`), weekly target & reward amount |
| `public.reward_claims` | Captain weekly recharge reward claims |
| `public.captains` | Registered Lane Captains, masked/contact info, assigned lane, shift, active & availability flags |
| `public.auth_rate_limits` | Shared 10-minute counters for sign-in and OTP requests |
| `public.otp_challenges` | Scrypt-hashed 6-digit OTPs (5-min TTL, 30s cooldown, max 5 attempts) |
| `public.captain_sessions` | SHA-256 hashed Bearer session tokens (24-hour TTL) |
| `public.admin_credentials` | Local first-run admin passcode hash |
| `public.admin_sessions` | 24-hour session token hashes, bound to the environment passcode when configured |
| `public.bookings` | Reservations, SHA-256 QR token hash, status lifecycle, Captain verification, penalty fields |
| `public.parking_records` | Operational log (`REPORT`, `CHECKIN`, `CHECKOUT`, `AUTO_EXPIRE`) — auto-purged after **7 days** |
| `public.audit_logs` | Security & operational audit trail across `DRIVER`, `CAPTAIN`, `ADMIN`, and `SYSTEM` |

---

## 7. API Endpoint Summary

| Group | Method & Path | Auth | Purpose |
| --- | --- | --- | --- |
| **Health & State** | `GET /api/health` | Public | Verify Supabase connection & lane count |
| | `GET /api/stream` | Public | Real-time SSE stream (closes after 1 event on Vercel; client falls back to 5s polling) |
| | `GET /api/state` | Public | Public lanes, KPIs, parity, check-ins, events and reward claims without phone numbers |
| | `GET /api/lanes?area=` | Public | Filter computed lane list by area |
| **Operations** | `POST /api/report` | Captain | Update assigned lane status (`EMPTY`/`HALF`/`FULL`) |
| | `POST /api/checkin` | Public | Start a 60-minute pass and set a private HttpOnly cookie scoped to checkout |
| | `POST /api/checkout` | Checkout cookie | Release the matching unexpired pass using its `checkInId` |
| | `POST /api/whatsapp` | Public | Nearest legal lane lookup + Google Maps link |
| **Bookings** | `GET /api/bookings/availability` | Public | Check slot capacity, parity legality, and ₹ charge |
| | `POST /api/bookings` | Public | Create reservation (returns `402` if unpaid penalty) |
| | `POST /api/bookings/lookup` | QR Token | Refresh driver's own bookings using `{ id, qrToken }` |
| | `POST /api/bookings/:id/arrive` | QR Token | Mark driver arrived (`AWAITING_VERIFICATION`) |
| | `POST /api/bookings/:id/cancel` | QR Token | Cancel reservation and release slot |
| | `POST /api/bookings/:id/complete` | QR/Captain/Admin | Complete parking and apply overstay penalty if late |
| | `POST /api/bookings/:id/pay-penalty` | QR Token | Mark unpaid expiry/overstay penalty as `PAID` |
| **Captain Auth & QR** | `POST /api/captain/register` | Public | Apply for admin approval as a Lane Captain |
| | `GET /api/captain/mobile-check` | Public | Pre-check if mobile is registered & active |
| | `POST /api/captain/auth/firebase` | Public | Exchange Firebase Phone Auth ID token for session |
| | `POST /api/captain/otp/send` | Public | Send a 6-digit OTP through the configured gateway or explicitly enabled demo mode |
| | `POST /api/captain/otp/verify` | Public | Verify OTP and issue 24h Bearer session |
| | `GET /api/captain/me` | Captain | Current Captain profile (masked mobile) |
| | `POST /api/captain/logout` | Captain | Revoke session token |
| | `POST /api/captain/availability` | Captain | Set `ON_DUTY` / `ON_BREAK` / `OFF_DUTY` |
| | `GET /api/captain/bookings` | Captain | List bookings for assigned lane only |
| | `POST /api/captain/qr/verify` | Captain | Validate QR token, lane scope, and penalty warnings |
| | `POST /api/captain/qr/approve` | Captain | Approve booking (replay-safe) |
| | `POST /api/captain/qr/start` | Captain | Transition `APPROVED` → `ACTIVE` |
| | `POST /api/captain/qr/reject` | Captain | Reject booking with reason |
| | `POST /api/admin/claim` | Captain | Record weekly ₹50 reward claim |
| **Records & Admin** | `GET /api/parking-records` | Captain / Admin | 7-day parking records (lane-scoped for Captains) |
| | `GET /api/admin/auth/status` | Public | Check if Admin passcode is configured/authenticated |
| | `POST /api/admin/auth/setup` | Development only | Set initial Admin passcode (min 6 chars) |
| | `POST /api/admin/auth/login` | Public | Sign in to Admin session |
| | `POST /api/admin/auth/logout` | Admin | Revoke Admin session |
| | `GET/POST /api/admin/captains` | Admin | List or add Captains |
| | `PATCH /api/admin/captains/:id` | Admin | Approve, edit, reassign, activate or deactivate a Captain |
| | `GET /api/admin/bookings` | Admin | List all bookings across all lanes |
| | `POST /api/admin/bookings/:id/waive-penalty` | Admin | Waive an unpaid penalty |
| | `POST /api/admin/bookings/:id/simulate-expiry` | Admin | Force overdue expiry to demonstrate penalty flow |
| | `GET /api/admin/audit-logs` | Admin | View audit trail |
| | `POST /api/admin/parity` | Admin | Set Odd/Even override (`AUTO`/`ODD`/`EVEN`) |
| | `POST /api/admin/reset` | Admin | Reset lane baseline state in Supabase |

---

## 8. Local Setup, Running & Deployment

### Deploying the security changes

1. Apply `supabase/migrations/20261224090000_phase1_security.sql` after the initial schema and before deploying this server. The server needs the new columns and the `consume_auth_attempt` function. Existing Captains retain their account status. Check-ins created before the migration expire normally and have no manual checkout credential.
2. Set `ADMIN_PASSCODE` on the server for each Vercel deployment. Admin access stays disabled if the passcode is missing. Admins must sign in again after this update and whenever the passcode changes.
3. Keep `DEMO_MODE` disabled on a live database. An isolated demo can enable previews with `DEMO_MODE=true` and no `SMS_WEBHOOK_URL`. Anyone who knows an approved Captain’s mobile number can sign in with preview codes. A configured webhook takes precedence and delivery failures return an error. The **Demo payment** label applies independently of OTP mode. Confirming a booking records it as paid without moving money.
4. Serve the client and API from the same HTTPS origin. The browser retains a separate, short-lived HttpOnly cookie for each pass. Losing the cookie leaves the pass to expire automatically.

The API allows five admin login attempts per IP every ten minutes. The SMS endpoint and Firebase registration check share limits of five requests per mobile number and 15 per IP over ten minutes. OTP verification allows ten attempts per mobile number and 30 per IP over ten minutes, with five attempts per challenge. Firebase token exchange allows 30 attempts per IP over ten minutes. Rate-limited requests return HTTP 429 with a `Retry-After` header. Firebase handles its own direct SMS traffic. On Vercel the API uses the [Vercel forwarding header](https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for) for the IP limit. The migration restricts [function execution](https://supabase.com/docs/guides/database/functions#function-privileges) to the server role.

### Environment Variables (`.env`)

Copy `.env.example` to `.env` and fill in your Supabase secret key:

```env
PORT=3000
APP_URL="http://localhost:3000"

# Supabase (Project: amwiroofowqszornbhmf)
SUPABASE_URL=https://amwiroofowqszornbhmf.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_UV8cj8ooGu1N314fVAJdfw_g8aHzYTY
SUPABASE_JWKS_URL=https://amwiroofowqszornbhmf.supabase.co/auth/v1/.well-known/jwks.json
SUPABASE_SECRET_KEY=   # Get from Supabase Dashboard -> Settings -> API Keys

# Required for production admin access
ADMIN_PASSCODE=        # If unset, Admin Dashboard offers first-run setup

# Optional server-side SMS gateway
SMS_WEBHOOK_URL=       # Optional SMS gateway for non-Firebase OTP fallback
SMS_API_KEY=
```

### Commands

```bash
# Install dependencies
npm install

# Run full-stack dev mode (Vite on :5173 + Express API on :3000)
npm run dev

# Run the isolated security regression tests
npm run test:security

# Typecheck both client and server
npm run lint

# Build production client bundle (client/dist)
npm run build
```

### Pre-Seeded Demo Accounts & Data

- **Seeded Captains**:
  - `Rajesh Deshmukh` — Mobile: `9822100001` (`GP-NGP-101`, Sitabuldi — Variety Square Side Lane 2)
  - `Suresh Kamble` — Mobile: `9822100002` (`GP-NGP-102`, Dharampeth — West High Court Side Lane 1)
- **Vercel Deployment**:
  - Project `gullypass-nagpur` is linked to `Gaurang0510/Metrothon` (`main`) and deploys automatically on push.
  - Required Vercel env vars: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_JWKS_URL`, `SUPABASE_SECRET_KEY`.
  - For live Firebase Phone Auth SMS OTP in production, ensure `gullypass-nagpur.vercel.app` is added under **Firebase Console → Authentication → Settings → Authorized domains**.


---

## Pilot Usability, Free Parking & Security Updates

### Environment Variables (Vercel & Local)
- `ADMIN_PASSCODE`: **Required on Vercel / production.** When set, `/api/admin/auth/setup` is completely disabled even in local development.
- `ALLOW_PREVIEW_OTP`: Set to `true` **only** in local development if no SMS gateway is configured. Must **never** be set to `true` in production (ignored when `NODE_ENV=production` or `VERCEL_ENV=production`).
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_JWKS_URL`, `SUPABASE_SECRET_KEY`: Server uses `SUPABASE_SECRET_KEY` (never exposed to the client bundle).

### Supabase Migrations
1. `supabase/migrations/20261224120000_free_parking_fee_types.sql`:
   - Adds `fee_type` (`'free' | 'paid' | 'reservable'`), `fee_note`, and `fee_verified` to `public.lanes`.
   - Sets existing booking-enabled lanes to `'reservable'` (`fee_verified = true`).
2. `supabase/migrations/20261224130000_lane_photos.sql`:
   - Adds `photo_urls text[]`, `photo_captions jsonb`, and `street_view_url text` to `public.lanes`.
   - Creates the `lane-photos` Storage bucket (public read, no public write; uploads go through Express with `SUPABASE_SECRET_KEY`).

### New & Updated API Endpoints
- `GET /api/state?fee=free` and `GET /api/lanes?fee=free`: Optional `fee` filter (`free`, `paid`, `reservable`).
- `POST /api/checkin`, `POST /api/bookings`, `POST /api/whatsapp`, `POST /api/captain/otp/send`: Rate-limited per IP and per `x-device-id` via `consume_auth_attempt` (returns HTTP `429` with `Retry-After` and `RATE_LIMITED`).
- `GET /api/bookings/availability` & `POST /api/bookings`: Rejects `fee_type = 'free'` lanes with HTTP `400` (`FREE_LANE_NO_BOOKING`).
- `PATCH /api/admin/lanes/:id/fee` (Admin auth): Updates `feeType`, `feeNote`, `feeVerified`.
- `POST /api/admin/lanes/:id/photos` & `DELETE /api/admin/lanes/:id/photos` (Admin auth): Multipart JPEG/PNG/WebP upload (max 5 MB, max 5 per lane, resized & EXIF-stripped in browser) and deletion.

### New Driver & Admin Features
- **One-Answer Home**: First-load language (`English` / `हिन्दी` / `मराठी`) and vehicle (`2W` / `4W`) pickers remembered in `localStorage`, followed by a single hero card recommending the best open lane (preferring free public lanes) with a large **Navigate in Google Maps** button, **Open Map**, and **Other lanes**.
- **Plain Wording & Data Trust**: Status labels (`Plenty`, `Filling`, `Full`, `Closed today`) always pair icons with color; `shared/occupancy.ts` exposes `dataSource` (`CAPTAIN_REPORT` < 60 min vs `TIME_PRIOR` dashed badge); 3-line **How it works** modal.
- **Driver Flow & Offline Resilience**: One-tap **I'm leaving** button, 50-minute check-in reminder banner, `localStorage` last-known-state fallback with `"Couldn't refresh, showing last known data"` banner and 30s retry, WhatsApp share with `/?lane=<id>` deep link, and a **High contrast / No blur** toggle (`reduced-effects`).
- **Admin Printable QR Signboards**: Generates printable QR cards per lane opening `/?lane=<id>`.
- **Multilingual Voice Assistant**: Web Speech API (`en-IN`, `hi-IN`, `mr-IN`) with keyword-matching intent parser (`client/src/lib/voiceIntent.ts`), confirmation buttons before searching, spoken answers (`SpeechSynthesis`) with replay/mute, and 8s timeout.
  - **Limitations**: Voice recognition requires an active internet connection and a browser supporting `SpeechRecognition` / `webkitSpeechRecognition` (e.g. Chrome on Android/desktop); recognition accuracy varies in street noise; no audio is stored or sent to our servers.

### Automated Tests
- `npm run test:security` — 10 server security & fee-guard tests.
- `npm run test:voice` — 30-phrase multilingual voice intent parser tests (EN/HI/MR).
- `npm run lint` & `npm run build` — TypeScript + Vite production bundle verification.

### Manual Test Checklist
- [ ] **First-load pickers**: Clear `localStorage`, open `/`, pick language (`English` / `हिन्दी` / `मराठी`) then vehicle (`2W` / `4W`); reload and verify pickers are skipped and `"Change"` re-opens them.
- [ ] **Hero card with & without location**: Grant GPS and verify distance updates; deny GPS and verify fallback to selected area center without errors.
- [ ] **Free lane hides payment UI**: Open a `free` lane card and bottom sheet; confirm Reserve Slot, tariff, QR pass, and penalties are completely hidden.
- [ ] **Booking on free lane rejected**: `POST /api/bookings` or `GET /api/bookings/availability` for a `free` lane returns `400` (`FREE_LANE_NO_BOOKING`).
- [ ] **Free only filter**: Toggle `"Free only"` chip (desktop & mobile filter drawer) and verify only free lanes appear.
- [ ] **Photo upload & remove**: In `/admin` (signed in), upload a JPEG/PNG/WebP with caption, verify preview and gallery in Driver bottom sheet, then remove it.
- [ ] **Offline banner**: Disable network in DevTools; reload or wait for poll and verify last known data remains visible with `"Couldn't refresh, showing last known data"`.
- [ ] **WhatsApp deep link**: Open `/?lane=sitabuldi-free-annex` directly and verify the lane details bottom sheet opens for that lane.
- [ ] **Leave button**: Tap `"I Parked Here"`, verify `"I'm leaving"` appears beside it and releases the spot on tap.
- [ ] **Rate limits**: Send >15 `POST /api/checkin` requests from one `x-device-id` and verify HTTP `429` + translated message.
- [ ] **Admin lockout**: Verify `/api/admin/auth/setup` returns `403` when `ADMIN_PASSCODE` is set or in production.
- [ ] **Voice in EN / HI / MR**: Test on a low-end Android phone in Chrome for all 3 languages, and test with microphone permission denied and in an unsupported browser.

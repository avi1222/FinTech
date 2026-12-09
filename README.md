# RecoverIQ

**One case. One trail. Full visibility.**

RecoverIQ is an AI-powered, compliance-first debt collections platform built for Indian banks and NBFCs (Quasar 5.0 FinTech Track). It unifies an offline-first mobile-friendly Field Agent PWA and role-scoped Manager/Executive Command Dashboards over a single auditable SQLite ledger.

> **Synthetic Data Notice:** All 3,000 borrower accounts, phone numbers, addresses, GPS coordinates, and payment records seeded by this prototype are **100% synthetic** and masked by default (`XXXXXX4521`).

---

## Quick Start (One Command)

### Prerequisites
- Node.js `>= 20` (tested on `v22.23.5`)
- npm `>= 10`

### 1. Install dependencies & seed database
```bash
npm install
npm --prefix server install
npm --prefix client install
npm run seed
```

### 2. Run locally (Backend API + Frontend PWA)
```bash
npm run dev
```
- **Web App / Agent PWA:** http://localhost:5173
- **API Server:** http://localhost:4000/api/health

### Production build & unit tests
```bash
npm run test     # Runs Vitest suite (scoring, payment state machine, compliance engine, audit hash chain)
npm run build    # Compiles TypeScript server & builds Vite client bundle
npm run start    # Serves API + built client on http://localhost:4000
```

---

## Demo Credentials

All seeded accounts share the demo password **`RecoverIQ@2026`** (one-click login buttons are available directly on `/login`).

| Role | Email | Password | Scope |
| --- | --- | --- | --- |
| **Executive (CRO)** | `exec@recoveriq.in` | `RecoverIQ@2026` | All 5 states, 3,000 cases, Pilot-to-Scale, Demo Mode |
| **Level-1 Manager (West & North)** | `l1.west@recoveriq.in` | `RecoverIQ@2026` | Maharashtra, Gujarat, Delhi NCR |
| **Level-1 Manager (South)** | `l1.south@recoveriq.in` | `RecoverIQ@2026` | Karnataka, Tamil Nadu |
| **Level-2 Manager (Pune & MH)** | `l2.pune@recoveriq.in` | `RecoverIQ@2026` | Pune, Nagpur, Nashik team (9 agents) |
| **Level-2 Manager (Karnataka)** | `l2.bengaluru@recoveriq.in` | `RecoverIQ@2026` | Bengaluru & Mysuru team (7 agents) |
| **Field Agent (Pune #1)** | `agent.pune1@recoveriq.in` | `RecoverIQ@2026` | Mobile PWA · Pune pin-code cluster only |
| **Field Agent (Bengaluru #1)** | `agent.blr1@recoveriq.in` | `RecoverIQ@2026` | Mobile PWA · Bengaluru pin-code cluster only |

---

## Architecture & Adapter Seams

- **Frontend (`client/`):** React 18, TypeScript, Tailwind CSS v3, Vite, Leaflet (`L.circleMarker`), Recharts, `idb` IndexedDB offline store, Web Speech API voice capture, PWA manifest + Service Worker (`/sw.js`).
- **Backend (`server/`):** Node.js, Express, TypeScript, SQLite (`better-sqlite3` WAL), JWT authentication + server-side `buildCaseScopeSql` / `assertCaseInScope`, field-level AES-256-GCM encryption (`cryptoService.ts`), SHA-256 hash-chained audit trail (`auditService.ts`), SSE live event stream (`/api/events/stream`).
- **External Adapters (zero paid keys required):**
  - `PaymentGatewayAdapter` -> `MockRazorpayGateway` (`server/src/adapters/paymentGateway.ts`): signed expiring tokens & HMAC-SHA256 webhook verification.
  - `MessagingAdapter` -> `MockMessagingProvider` (`server/src/adapters/messaging.ts`): localized templates (`en/hi/mr/kn/gu/ta`) + simulated delivery events & INR cost.
  - `InsightExtractorAdapter` -> `MultilingualLexiconExtractor` (`server/src/adapters/insightExtractor.ts`): extracts reason category, promised date, sentiment (-1..+1), and hardship flag from English, Hindi (Devanagari & Hinglish), and Marathi (Devanagari & Roman). Switches to `LlmInsightExtractor` automatically if `LLM_API_URL` & `LLM_API_KEY` are set.

---

## 5-Minute Live Demo Script

1. **Login & Least-Privilege Scoping (`/login`):**
   - Sign in as **Field Agent (Pune)** (`agent.pune1@recoveriq.in`) to view the 360px thumb-friendly PWA worklist ranked by explainable risk score (`+18 DPD`, `+16 missed EMIs`, `-10 paid last cycle`).
   - Tap a case -> click **Reveal Masked PII** -> confirm reveal is logged in the audit trail.
2. **Offline-First PWA Queue:**
   - Tap **Online -> Offline Sim** in the top bar (or open **Queue** tab). Log a call or GPS check-in (try **Simulate >500m Away** to see the distance flag).
   - Switch back **Online** -> watch IndexedDB replay actions automatically via `X-Idempotency-Key` with zero duplicates.
3. **Multilingual Voice/Verbatim Note & Sentiment Map:**
   - On a case, open **Capture Borrower's Exact Words**, choose **Hindi** or **Marathi** (use mic or tap **Sample: Hindi (Job Loss)** / **Sample: Marathi (Medical)**), click **Extract Structured Insights**, adjust if needed, and **Confirm & Save**.
   - Sign in as **Executive** (`exec@recoveriq.in`) -> open **Sentiment Map** -> click the updated city bubble on the Leaflet India map to drill down into scoped notes.
4. **Intake Deduplication & Live Rules:**
   - Open **Cases & Intake** -> click **Sample CSV (with dupes)** -> upload `sample-data/overdue_intake_sample.csv` -> verify report shows **12 loaded, 8 duplicates skipped, 2 errors**.
   - Open **Settings** -> edit Default Classification rule and click **Save & Apply Live**.
5. **Compliance Engine & Payment Webhook State Machine:**
   - Open **Nudges & Payments** -> set **Simulated Send Hour = 21:00** -> click **Dispatch Nudge** -> blocked with `RBI_QUIET_HOURS`. Switch to **11:00** -> send -> open the generated checkout link `/pay/:token` -> click **Simulate Payment Success** -> verify case moves `PAYMENT_PENDING -> PAID` with instant receipt `RCPT-...` -> click **Replay Duplicate Event** in Webhook Simulator -> returns `duplicate_ignored`.
6. **Time Machine, Learning Loop & Tamper-Evident Audit:**
   - Click **Demo Controls** (top-right, Executive only) -> **+3 Days** to watch overdue promises auto-break and escalate.
   - Open **Model Review** -> inspect empirical weight proposals and click **Approve & Apply**.
   - Click **Tamper Audit Row** in Demo Controls -> open **Audit Trail** -> click **Verify Integrity** to see the exact tampered `seq_no` and SHA-256 mismatch highlighted.

---

## Simplified / Mocked External Integrations

- **Payment Gateway:** `MockRazorpayGateway` simulates order creation, UPI/Card checkout UI, and real HMAC-SHA256 webhooks locally without live Razorpay credentials.
- **SMS / WhatsApp / Email Delivery:** `MockMessagingProvider` renders real localized templates and records delivery events and INR unit costs (`₹0.85` WhatsApp, `₹0.25` SMS, `₹0.05` Email) locally without Gupshup/Twilio/SES keys.
- **NLP Insight Extraction:** Uses deterministic multilingual rules & lexicon scoring (`MultilingualLexiconExtractor`) by default; optional OpenAI-compatible `LlmInsightExtractor` activates automatically if `LLM_API_URL` and `LLM_API_KEY` env vars are provided.
- **Map Tiles:** Uses OpenStreetMap standard tiles via Leaflet (works online; circle markers and all app data remain functional locally).

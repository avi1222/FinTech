# RecoverIQ — Ethical AI Debt Collections Platform

> **"One case. One trail. Full visibility."**
> Built for **Quasar 5.0 FinTech** · Synthetic data / simulated gateway and messaging.

RecoverIQ unifies explainable delinquency risk & action-priority scoring, Compliance-as-Code outreach guardrails, an offline-first 390px Field Agent PWA, multilingual voice/text insight capture across 6 Indian languages, HMAC-verified payment links, a self-service borrower portal, and a SHA-256 tamper-evident audit ledger.

---

## Architecture Overview

```
┌────────────────────────────────────────────────────────────────────────────┐
│ Client (React 18 + Vite + Tailwind + Leaflet + Recharts + IndexedDB PWA)  │
│  ├─ /                  Public Landing + Judge Mode (11-step Tour) + Reset │
│  ├─ /p/:code           Public Borrower Self-Service Portal (6 languages)   │
│  ├─ /dashboard         Executive Control Tower, Daily Briefing, Map, Cost  │
│  ├─ /cases & /:id      Cases Intake + Explainable Risk/Priority + NBA + PDF│
│  ├─ /allocation        Agent Load & One-Click Same-City Auto-Rebalance     │
│  ├─ /compliance        Compliance-as-Code Gate ("0 violations to borrowers")│
│  ├─ /audit             SHA-256 Chained Ledger + Verify + Tamper + Restore  │
│  ├─ /sentiment         6-Lang Sentiment Map (Esri/CARTO + India GeoJSON)   │
│  ├─ /nudges-payments   Outreach Simulator + HMAC Webhook Console           │
│  ├─ /simulator         Honest Impact Simulator (Spreadsheet vs RecoverIQ)  │
│  ├─ /scale             Tenant->Branch Rollup + Architecture + 10.5k Load Test│
│  └─ /agent/*           390px Offline-First Field PWA + Route Planner       │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │ REST + SSE + HMAC Webhooks + JWT/RBAC
┌────────────────────────────────────▼───────────────────────────────────────┐
│ Server (Node.js 22 + Express + better-sqlite3 WAL + PDFKit + Vitest)      │
│  ├─ Middleware: Helmet (strict-origin-when-cross-origin), CORS, Rate Limit │
│  ├─ Auth & RBAC: bcrypt hashes, JWT 24h + /api/auth/refresh, row-level SQL │
│  ├─ Core Engines: Scoring/Priority/NBA, Compliance Gate, PTP/SLA Sweep,    │
│  │                Payment State Machine, SHA-256 Audit Chain, Route Planner│
│  └─ Pluggable Adapters: Messaging, Payment Gateway, Insight Extractor, LLM │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## Quick Start (Local Development & Production Build)

**Prerequisites:** Node.js `>= 20` (tested on `v22.23.5`) and npm `>= 10`.

```bash
# 1. Install dependencies (root, server, client)
npm install
npm --prefix server install
npm --prefix client install

# 2. Seed deterministic demo dataset (3,000 cases, 49 users, 6,000+ audit rows)
npm run seed

# 3a. Development mode (API on :4000, Vite dev proxy on :5173)
npm run dev

# 3b. Production build & single-process run
npm run build
npm run start
```

### Environment Variables (`.env.example`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | HTTP port for Express API + static SPA |
| `NODE_ENV` | `development` | `production` enables SPA serving & strict error hiding |
| `DB_PATH` | `./data/recoveriq.db` | SQLite database file path (WAL mode, auto-migrated & seeded if empty) |
| `JWT_SECRET` | dev fallback | Secret for signing 24h JWT tokens |
| `ENCRYPTION_KEY` | dev fallback | 32-byte hex key for AES-256-GCM PII encryption |
| `GATEWAY_WEBHOOK_SECRET` | dev fallback | HMAC-SHA256 secret for payment gateway webhook verification |
| `PAYMENT_LINK_SECRET` | dev fallback | HMAC secret for signing expiring `/p/:code` borrower links |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed CORS origins (comma-separated in production) |
| `PUBLIC_BASE_URL` | request origin fallback | Public URL used inside SMS/WhatsApp short links |
| `KEEP_ALIVE_URL` | unset | Optional self-ping URL every 14m to mitigate cold starts |
| `LLM_API_URL` / `LLM_API_KEY` / `LLM_MODEL` | unset | Optional external LLM adapter (deterministic lexicon & briefing templates used by default) |

---

## Demo Credentials (Synthetic Dataset)

All seeded accounts share the password **`RecoverIQ@2026`** and can be launched via one-click cards on `/` or `/login`:

| Role | Scope | Email | Default View |
|---|---|---|---|
| **Executive (CRO)** | Pan-India (`5` states, `3,000` cases) | `exec@recoveriq.in` | `/dashboard` |
| **L1 Manager (West/North)** | Maharashtra, Gujarat, Delhi NCR | `l1.west@recoveriq.in` | `/dashboard` |
| **L1 Manager (South)** | Karnataka, Tamil Nadu | `l1.south@recoveriq.in` | `/dashboard` |
| **L2 Manager (Pune Team)** | Pune, Nagpur, Nashik agents | `l2.pune@recoveriq.in` | `/dashboard` |
| **L2 Manager (Bengaluru Team)** | Bengaluru, Mysuru agents | `l2.bengaluru@recoveriq.in` | `/dashboard` |
| **Field Agent (Pune #1)** | Assigned Pune pin cluster (`390px` PWA) | `agent.pune1@recoveriq.in` | `/agent` |
| **Field Agent (Bengaluru #1)** | Assigned Bengaluru pin cluster | `agent.blr1@recoveriq.in` | `/agent` |
| **Field Agent (Mumbai #1)** | Assigned Mumbai pin cluster | `agent.mumbai1@recoveriq.in` | `/agent` |

---

## PS-Requirement Traceability Matrix

| Problem Statement / Engineering Requirement | Screen / Route | Key Implementation Proof |
|---|---|---|
| Explainable delinquency scoring without 100-saturation | `/cases`, `/cases/:id` | Concave diminishing curves (`0..99`, `0%` at 100), separated Priority Rank (`Risk × Value × Contact × Policy`) + Next-Best-Action + top 5 reason codes |
| Digital vs Field vs Hardship/Assisted Care routing | `/cases`, `/agent` (`Care Queue`), `/cases/:id` | Automatic threshold routing + `ASSISTED_RESTRUCTURE` Care Queue isolation for hardship cases; disputed cases held in SLA queue |
| Deterministic Compliance-as-Code guardrail | `/compliance`, `/nudges-payments` | Single gate checking quiet hours (08:00–19:00 IST), weekly caps, opt-in consents, dispute holds, hardship soft-touch -> `0 violations reaching borrowers` |
| Offline-first Field Agent mobile workflow | `/agent`, `/agent/checkins`, `/agent/route` | `390px` responsive PWA, IndexedDB offline action queue, `X-Idempotency-Key` exactly-once replay, Haversine GPS distance check (`>500m` flag) |
| Priority-weighted daily field route optimization | `/agent/route` | Nearest-neighbour planner excluding PAID/DISPUTED/Hardship within IST contact hours; distance, drive mins & expected recovery on map |
| Multilingual borrower voice/text notes & sentiment map | `/agent/cases/:id`, `/sentiment` | 6-language lexicon (`en`, `hi`, `mr`, `kn`, `gu`, `ta`), mandatory agent confirmation, verbatim retention, 3-way mood map + offline GeoJSON fallback |
| Verifiable payment state machine + borrower portal | `/p/:code`, `/nudges-payments` | User actions move to `PAYMENT_PENDING` only; `PAID` requires HMAC-SHA256 verified webhook; idempotent replay (`duplicate_ignored`); 6-language self-service portal |
| Regulator-ready SHA-256 audit ledger & PDF dossier | `/audit`, `/cases/:id` (`Trail` & PDF) | 6,000+ chained entries verified in milliseconds, live Tamper & Restore demo, streaming 20k check `< 3s`, one-click Case Dossier PDF |
| Transparent economics, workload balancing & scale | `/dashboard`, `/allocation`, `/simulator`, `/scale` | Fully loaded Cost per ₹100 (`₹3.73`), same-city overload rebalancing (`0` >100%), Impact Simulator, real `10,500`-case load test report |

---

## Honest Mocked vs Real Components

| Component | Status | Notes |
|---|---|---|
| **Risk, Priority, NBA & Compliance Engines** | **Real** | Deterministic mathematical scoring, logistic prior, policy rules, and audit chain running live against SQLite |
| **SHA-256 Audit Ledger & Streaming Verify** | **Real** | Cryptographic hash linking verified in ~59 ms (6,011 rows) and < 3s (20,000 rows) |
| **RBAC Row-Level Scope & AES-256-GCM PII Encryption** | **Real** | SQLite scope predicates enforce 403 cross-team/cross-region blocks; masked PII on default endpoints |
| **Case Dossier PDF & Route Planner** | **Real** | Server-side PDFKit generation (`application/pdf`) and Haversine nearest-neighbour routing |
| **Load Benchmark (`10,500` cases)** | **Real** | Measured locally with `server/scripts/loadTest.ts` on 10,500 SQLite cases & 20,001 audit rows |
| **WhatsApp / SMS / Email Messaging (`messaging.ts`)** | **Mocked** | Adapter interface generates compliance-checked localized messages + `/p/:code` links without external BSP API keys |
| **Payment Gateway (`paymentGateway.ts`)** | **Mocked + Real HMAC** | Built-in checkout & webhook simulator signs real HMAC-SHA256 payloads verified identically to Razorpay webhooks |
| **Voice Recognition / Multilingual NLP** | **Simulated / Hybrid** | Optional Web Speech API + deterministic 6-language lexicon extractor (optional external LLM adapter disabled by default) |
| **Portfolio Loan & Payment Data** | **Synthetic** | Seeded deterministically with Mulberry32 seed `20260512` (labelled `"Simulated on synthetic data"` across the UI) |

---

## Testing & Verification Commands

```bash
# Unit & API tests (10 files, 31 tests — scoring, PTP, webhooks, RBAC, 20k audit chain, allocation, sentiment, route)
npm test

# Production TypeScript + Vite bundle build
npm run build

# End-to-End Playwright journey across roles, viewports, maps & payment flows
npm run test:e2e

# Optional 10,500-case isolated load benchmark
npx tsx server/scripts/loadTest.ts
```

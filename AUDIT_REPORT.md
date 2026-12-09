# RecoverIQ — Audit & Verification Report

**Product:** RecoverIQ (`"One case. One trail. Full visibility."`)
**Audit Date:** 09-Dec-2026
**Seed State:** Deterministic Mulberry32 (`20260512`) — `49` users, `3,000` synthetic cases, `6,000+` chained audit rows.

---

## 1. Issue -> Root Cause -> Fix -> Verification Matrix

| # | Issue / Requirement | Root Cause / Gap Found | Fix Implemented | Verification Evidence |
|---|---|---|---|---|
| 1 | **Map tiles blocked (`403 Access blocked`)** | Helmet defaulted to `Referrer-Policy: no-referrer`; public OSM blocked localhost; unauthenticated CARTO returned HTTP 200 with a 2,049-byte API-key watermark tile | Set `strict-origin-when-cross-origin`; configured CSP; added `VITE_CARTO_API_KEY` + key-free Esri Gray Canvas + bundled India States GeoJSON `tileerror` offline fallback | `verify_phase1.mjs`, `e2e/demo.spec.ts` (3 runs), `sentiment-map.png`, `worklist`/`agent_route_390.png`: **0 tile errors**, 0 `"Access blocked"` |
| 2 | **Promise-to-Pay rates stuck at `0%`** | Unseeded/broken status mapping, missing grace period, no small-sample guard | Added `ACTIVE/KEPT/BROKEN` lifecycle + `promiseGraceDays: 2`, `n < 5` `"Insufficient data"`, realistic agent/region/DPD spread (`60.1%` overall), tooltip formula, dynamic Model Review queries | `ptpLifecycle.test.ts` (PASS), `control-tower.png` (`60.1% · 594 kept / 989 resolved`) |
| 3 | **Near-empty Audit Trail (4 entries)** | Only a handful of routes logged audit; full load was unstreamed | Routed every state mutation, login, unmask & block via `logAudit`; seeded `6,000+` chained rows; streaming `stmt.iterate()` verification + Tamper & Restore + per-case Trail tab + CSV | `auditChain.test.ts` (20k rows `< 3s` PASS in `2,870ms` incl. inserts), `audit-verification.png` (`6,011 entries in 59 ms`), `e2e/demo.spec.ts` Tamper -> Restore |
| 4 | **Risk score 100 saturation & 97–99% priors** | Linear weights clamped early at 100; uncalibrated priors; no action ranking separation | Concave sqrt curves (`0` cases at `100`, range `0–99`), calibrated logistic prior (`5.7%–78.2%`), Priority Rank (`Risk × Value × Contact × Policy`), `Overdue now` vs `Total`, pagination & NBA | `scoring.test.ts` (5/5 PASS), `priorityAndNba.test.ts` (3/3 PASS), `case-detail-reasons.png` |
| 5 | **Hardcoded `localhost:5173` links in nudges** | Dev URL baked into templates | Added `PUBLIC_BASE_URL` env with request-origin fallback + `/p/<code>` short links served by the app | `pending-vs-paid.png`, `borrower-portal.png`, `e2e/demo.spec.ts` (`/p/:code`) |
| 6 | **Agent worklist queue & Care isolation** | Disputed/hardship/pending mixed into chase ranking | Split tabs: `Priority Queue`, `Care queue`, `On hold (dispute)` with SLA, `Awaiting confirmation`, `Promise tracker`; renamed Queue -> `Sync`; added `Route` | `worklist.png`, `agent_route_390.png` |
| 7 | **Sentiment collapsed / missing 3-way split** | Uniform synthetic sentiment & repeated quotes | Neutral `-0.2..+0.2` band, 48 distinct multilingual quotes (`en/hi/mr/kn/gu/ta`), 30d trends, `n < 10` warning, per-case mood | `sentiment.test.ts` (4/4 PASS), `sentiment-map.png` |
| 8 | **Misleading `0.04%` cost & fixed `₹36.8L` card** | Digital-only SMS math omitted salaries/travel/overhead | Fully loaded **Cost per ₹100 Recovered** (`₹3.73`: Digital `₹0.38` vs Field `₹5.43`), editable assumptions, formula projection badged `"Simulated on synthetic data"` | `control-tower.png`, `exec_simulator_1440.png` |
| 9 | **Agent overloads (>100% capacity)** | Unbalanced assignments across city peers | `Overloaded` badge/banner, same-city cluster Auto-balance reducing all agents `<= 100%`, `Needs more agents` alert | `allocation.test.ts` (PASS), `verify_phase2.mjs` (`120 moves, overloadedAfter=0`) |
| 10 | **Clipped Compliance row & overclaiming copy** | Non-scrollable list & `RBI Compliant` phrasing | Scrollable policy log, `Violations reaching borrowers: 0 (all blocked)`, `Policy pass rate`, `Aligned with RBI fair-practice principles (rules configurable, simulated)`, Settings regulatory note | `complianceEngine.test.ts` (7/7 PASS), `compliance-block.png` |
| 11 | **Weekly target, PII independence & templates** | All-time stats, predictable masked IDs, harsh phrasing | 7-day simulated target, independent random 12-digit masked accounts, respectful lender/helpline/STOP opt-out templates, documented scope | `verify_phase1.mjs`, `pending-vs-paid.png` |
| 12 | **Phase 2 Unseen Flows (CSV, GPS, Voice, Offline, RBAC)** | Needed end-to-end verification across roles | Verified CSV dedupe (`17/3/2`), GPS `>500m` flag, Hindi voice confirm, `PAYMENT_PENDING -> webhook -> PAID`, offline `DEDUPLICATED`, 403 isolation, PII masking | `verify_phase2.mjs` (12/12 PASS), `apiSecurity.test.ts` (2/2 PASS) |
| 13 | **Phase 3 Differentiators (A–H)** | Public tour, borrower portal, NBA override, Route, Dossier PDF, Simulator, Scale benchmark | Implemented all 8 differentiators; fixed `scale.ts` production `dist/` path lookup for `loadTestReport.json` | `scale-page.png`, `borrower-portal.png`, `case-detail-reasons.png`, `routePlanner.test.ts`, `loadTest.ts` |
| 14 | **Phase 4 PWA, Security, Fonts & Chunking** | Google Fonts blocked offline >5s; Vite bundle 1,009 kB | Removed blocking Google Fonts stylesheet; added `manualChunks` (`max 395.82 kB`, 0 warnings); `/health`, `/api/auth/refresh`, strict CORS, PWA manifest + maskable icon + `/sw.js` + `/offline.html` + `404` | `audit_pwa_perf.mjs`: FCP `264 ms`, `domContentLoaded 223 ms`, `swRegistered: true`, `imgsWithoutAlt: 0` |
| 15 | **Phase 5 E2E & Verification** | Needed multi-run E2E, full unit suite, screenshots, docs | Added 6 new test files (31 tests total), Playwright `e2e/demo.spec.ts`, 10 PNGs in `/SCREENSHOTS/` | `npm test` (10/10 files, 31/31 PASS), `npm run test:e2e` **passed 3 consecutive times** (`7.6s` each) |
| 16 | **Final Demo Hardening (Role Scoping, Backtest, Payment Reconciliation, Hero Case, `/demo-check`)** | Scale/Audit/Sentiment/Payments had unscoped queries; public reset-demo; Model Review lacked time-split backtest & Model Card; paying overdue wiped total outstanding; needed Hero Case & `/demo-check` | Scoped Scale, Audit, Sentiment, Payments, Allocation, Leaderboard; locked `reset-demo` to Executive; added 70/30 time-split coordinate-search backtest + Model Card + Fairness Check; reconciled all `recoveredInr` to `CAPTURED` `payment_attempts` & fixed overdue-vs-total settlement; added `case-0001` Nashik/Marathi Hero Case & `/demo-check` (12 checks) | `npm test` (**13/13 files, 37/37 PASS**), `npm run test:e2e` (PASS), `full-audit-screenshots.spec.ts` (PASS, 4 roles @ 1440px & 390px), `/demo-check` (**12/12 PASS in 82.75 ms**) |

---

## 2. Measured Load Test & Audit Benchmark

- **Dataset:** `10,500` cases, `20,001` chained SHA-256 audit entries (`loadtest_temp.db`)
- **Hardware:** `macOS Darwin x64`, `Intel(R) Core(TM) i7-9750H CPU @ 2.60GHz` (`12` cores, `16 GB` RAM), `Node v22.23.5`
- **Measured at:** `09-Dec-2026 16:01 IST` (`server/scripts/loadTest.ts`)

| Endpoint | Requests (Concurrency) | Errors | Throughput | p50 | p95 |
|---|---:|---:|---:|---:|---:|
| `GET /api/health` | 300 (30) | 0 | `1840.3 req/s` | `14.9 ms` | `29.04 ms` |
| `GET /api/cases?page=1&limit=25` | 150 (15) | 0 | `57 req/s` | `226.49 ms` | `473.61 ms` |
| `GET /api/dashboard/overview` | 60 (8) | 0 | `17 req/s` | `352.36 ms` | `813.19 ms` |
| `POST /api/audit/verify (20,000 rows)` | 10 (2) | 0 | `7.1 req/s` | `274.66 ms` | `297.16 ms` |

Single-run cold audit verification on `20,001` rows completed in `139 ms`.

---

## 3. Mocked vs Real Inventory

- **Real:** SQLite WAL ledger, Risk/Priority/NBA scoring, Compliance Engine, PTP/SLA scheduler, Payment State Machine + HMAC verification, SHA-256 hash chain + streaming verify, PDFKit Case Dossier export, Haversine nearest-neighbour route planner, AES-256-GCM PII encryption & RBAC SQL filtering.
- **Mocked / Synthetic (Zero Paid Keys):** Messaging transport (`server/src/adapters/messaging.ts`), Payment Gateway checkout (`server/src/adapters/paymentGateway.ts`), Multilingual Lexicon Extractor (`server/src/adapters/insightExtractor.ts`, with optional `LLM_API_URL` adapter), and synthetic seeded portfolio (`seed.ts`, PRNG `20260512`).
- **PWA / Lighthouse Note:** `lighthouse` CLI was not installed in this local macOS environment. Headless Chromium Playwright verified `first-contentful-paint: 264 ms`, `domContentLoaded: 223 ms`, `swRegistered: true`, `manifestHasMaskable: true`, `/offline.html` HTTP 200, `h1Count: 1`, `imgsWithoutAlt: 0`, `buttonsWithoutLabel: 0`, OG/Twitter/description metadata, and zero console/runtime errors.

---

## 4. Deploy Commands

### Local Production Verification
```bash
npm install && npm --prefix server install && npm --prefix client install
npm run build
npm run seed -- --reset
PUBLIC_BASE_URL=http://127.0.0.1:4000 NODE_ENV=production npm run start
```

### Render Deployment (`render.yaml`)
- **Build Command:** `npm install --include=dev && npm --prefix server install --include=dev && npm --prefix client install --include=dev && npm run build`
- **Start Command:** `npm run start`
- **Health Check Path:** `/api/health`
- **Required Production Env Vars:** `NODE_ENV=production`, `JWT_SECRET`, `ENCRYPTION_KEY`, `GATEWAY_WEBHOOK_SECRET`, `PAYMENT_LINK_SECRET`, `PUBLIC_BASE_URL=https://<your-service>.onrender.com`, optional `KEEP_ALIVE_URL=https://<your-service>.onrender.com/api/health`, `CLIENT_ORIGIN=https://<your-service>.onrender.com`.

---

## 5. Post-Deploy Verification Checklist

- [ ] **Health Check:** `GET /api/health` returns HTTP `200` with `"status": "ok"`, `"dbOk": true`, `"totalCases": 3000`, `"auditEntries": >= 6000`.
- [ ] **Demo Reset & Self-Check:** Authenticated Executive `POST /api/public/reset-demo` returns `200` with `"cases": 3000` (unauthenticated returns `401`); `/demo-check` reports `12/12` green checks.
- [ ] **All 4 Role Logins:** Verify 1-click or password login (`RecoverIQ@2026`) works for `exec@recoveriq.in`, `l1.west@recoveriq.in`, `l2.pune@recoveriq.in`, and `agent.pune1@recoveriq.in` (redirecting to `/agent`).
- [ ] **Map Tiles Load:** Visit `/dashboard`, `/sentiment`, and `/agent/route` -> DevTools Network confirms `200` on Esri/CARTO tiles (or GeoJSON vector renders cleanly with zero `"Access blocked"` text or failed tile errors).
- [ ] **Short Link & Webhook Roundtrip:** Dispatch a nudge -> open `/p/<code>` in an incognito window -> complete mock checkout -> verify case transitions `PAYMENT_PENDING -> PAID` and appears in `/audit` with green integrity verification.
- [ ] **Case Dossier & PWA:** Download `/api/cases/<id>/dossier.pdf` (starts with `%PDF-`) and verify `/manifest.webmanifest` + `/sw.js` return `200`.

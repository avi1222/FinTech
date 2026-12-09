# Changelog & Architectural Decisions

All notable engineering fixes, feature additions, and architectural decisions recorded autonomously during Phases 1–6.

---

## Final Demo Hardening (Phases 1–6)
- **Phase 1 — Strict Role Scoping & Public Reset Lock:**
  - Scoped `GET /api/scale/overview` (`buildCaseScopeSql`), `GET /api/audit` & `GET /api/audit/export.csv` (`buildAuditScopeSql`), `GET /api/sentiment/overview` (filtered `CITIES` to user's region/cluster), `GET /api/payments/recent`, `POST /api/allocation/reassign` (target agent scope validation), and `GET /api/leaderboard` (branch-team isolation for `AGENT`).
  - Fixed `DesktopShell.tsx` sidebar footer to render exact role scope (e.g., `L1 Manager, Maharashtra + Gujarat + Delhi NCR`).
  - Locked `POST /api/public/reset-demo` behind `authenticate`, `requireRole('EXECUTIVE')`, and `authRateLimiter`, and hid the Landing Page Reset button from non-Executive visitors (with confirmation dialog for Executive).
- **Phase 2 — Model Review Credibility (Time-Split Backtest, Coordinate Search & Model Card):**
  - Replaced hardcoded weight steps in `server/src/services/learningService.ts` with a 70% train / 30% out-of-time held-out backtest (`evaluateSplit`, `fitWeightsCoordinateSearch` with L2 regularization).
  - Computes ROC AUC, Precision@Top-10%, Precision@Top-100, Overdue Captured in Top Decile, and Brier Score before vs after; gates proposals with `NO_CHANGE_RECOMMENDED` when held-out metrics do not improve.
  - Added `Model Card & Governance` (`computeModelCard`) with 9 features, explainability method, data window, limitations, and a configurable-threshold Fairness Parity Check across State and Language groups.
  - Updated `hardshipWeight` explanation to state empirically why the weight moved or stayed unchanged, and audit-logged approvals/rejections with actor name and backtest metrics.
- **Phase 3 — Payment Reconciliation, NBA Rules, Templates, Audit & Projection:**
  - Reconciled `recoveredInr` and `weeklyRecoveredInr` across `dashboard.ts`, `leaderboard.ts`, `scale.ts`, and `public.ts` to sum confirmed `CAPTURED` rows in `payment_attempts`.
  - Fixed `processVerifiedWebhook` in `payments.ts` and `computeOverdueAmount` in `scoringService.ts` so paying `overdue_amount` reduces `overdue_amount` to `0` and credits `outstanding_amount` without wiping out remaining principal to `PAID`.
  - Added Leaderboard target attainment %, `Low sample (n<10)` flag, and formula tooltip; added Sentiment `Insufficient data (n<10)` and `Low sample (n<30)` warnings; removed English `(Overdue now)` leakage from non-English nudge templates; added `Show logins` toggle (default hiding `USER_LOGIN`) on Audit Trail; added 60% field-deflection sensitivity slider on the Control Tower Projection card; expanded NBA rules and expandable full-text tooltips in Cases table.
- **Phase 4 & 5 — Deterministic Hero Case, `/demo-check` & Render Readiness:**
  - Positioned `case-0001` (`Rajesh Deshmukh`, Nashik, Marathi job-loss note, `OVERDUE`, `hardship_flag=1`) as the coherent Hero Case across seed, Judge Tour, and `DEMO_SCRIPT.md`.
  - Added Executive-only `GET /api/demo/self-check` (`selfCheckService.ts`) and `/demo-check` (`DemoCheckPage.tsx`) running 12 critical checks with per-check timings (also logged on dev startup).
  - Verified zero `127.0.0.1` / `localhost` leaks in production paths and client bundle.
- **Phase 6 — Automated Tests & Documentation:**
  - Added `roleScoping.test.ts`, `backtest.test.ts`, and `reconciliation.test.ts` (13 test files, 37 unit/API tests passing) plus Playwright 4-role 1440px/390px verification (`e2e/demo.spec.ts` and `e2e/full-audit-screenshots.spec.ts`).

---

## Phase 1 — Visible Defect Resolution
- **Maps & Referrer Policy (`server/src/index.ts`, `client/src/components/maps/*`, `client/src/data/indiaStatesGeoJson.ts`):**
  - Updated Helmet `Referrer-Policy` to `strict-origin-when-cross-origin` and whitelisted map tile domains in CSP `imgSrc` / `styleSrc`.
  - **Architectural Decision (Map Tiles):** Testing uncovered that public `tile.openstreetmap.org` returned `x-blocked: Access denied` on localhost referrers, and unauthenticated `basemaps.cartocdn.com` returned HTTP 200 with a 2,049-byte `"API KEY REQUIRED"` watermark PNG (`etag: wm-...`). Configured `VITE_CARTO_API_KEY` support and switched default basemap to key-free Esri Light/Dark Gray Canvas (`server.arcgisonline.com`), backed by a bundled India States GeoJSON vector layer + `tileerror` fallback so maps remain readable offline with zero error tiles.
- **Google Fonts Blocking Fix (`client/index.html`):** Removed external render-blocking Google Fonts `<link>` tags that timed out >5s in restricted/offline runs and caused CSP console errors; fell back cleanly to Inter/system UI font stacks.
- **PTP Lifecycle & Deterministic Seed (`server/src/services/ptpService.ts`, `server/src/db/seed.ts`):**
  - Added `promiseGraceDays: 2`, fixed `ACTIVE` / `KEPT` / `BROKEN` tracking, enforced `"Insufficient data"` when `KEPT + BROKEN < 5`, replaced `Math.random()` with seeded Mulberry32 PRNG (`20260512`) producing a `60.1%` overall promise-kept rate spread realistically across agents, cities, and DPD buckets (`~67.6%` at 0–30 down to `~45.5%` at 90+).
  - Leaderboard composites recomputed from kept rate + recovery + compliance and formula shown in UI tooltip.
  - Model Review explanations queried dynamically from live DB stats at proposal time.
- **Audit Hash Chain (`server/src/services/auditService.ts`, `server/src/routes/audit.ts`, `client/src/pages/manager/AuditTrailPage.tsx`):**
  - Routed all state transitions, logins, blocks, unmasks, and proposals through `logAudit`; seeded `6,000+` chained entries.
  - Switched `verifyAuditChain` to streaming `stmt.iterate()` (~59 ms for 6k rows, < 3s verified for 20,000 rows). Added pagination, search/filters, CSV export, `Demo: Tamper Row` pinpoint report, `Restore Chain`, and per-case `Trail` tab with SHA-256 Verified badge.
- **Bounded Risk Score & Priority Ranking (`server/src/services/scoringService.ts`, `client/src/pages/manager/CasesIntakePage.tsx`):**
  - Replaced saturating linear weights with square-root diminishing curves (`0` cases at `100` out of 3,000; range `0–99`, avg `41.5`) and calibrated logistic statistical prior (`5.7%–78.2%` with cycle count).
  - Separated `Risk` from `Priority = Risk × Recoverable Value × Contactability × Policy`, added `Overdue now` vs `Total outstanding`, pagination, sorting, varied timestamps, and `Next Best Action` column.
- **Short Links & Respectful Nudge Templates (`server/src/services/linkService.ts`, `server/src/adapters/messaging.ts`):**
  - Eliminated hardcoded `http://localhost:5173`; added `PUBLIC_BASE_URL` / request-origin resolution and `/p/<code>` short links mapped to signed expiring tokens.
  - Updated English, Hindi, Marathi, Kannada, Gujarati, and Tamil nudge templates to respectful wording featuring lender name (`RecoverIQ Partner NBFC`), helpline (`1800-000-2026`), and opt-out instruction (`Reply STOP to opt out`).
- **Agent Worklist & Care Queue (`client/src/pages/agent/AgentWorklistPage.tsx`, `AgentMobileShell.tsx`):**
  - Isolated `DISPUTED` into `On hold (dispute)`, hardship/assisted cases into `Care queue`, `PAYMENT_PENDING` into `Awaiting confirmation`, and `PROMISED` into `Promise tracker`. Renamed `Queue` tab to `Sync` (cloud icon) and added `Route` navigation.
- **3-Way Multilingual Sentiment (`server/src/adapters/insightExtractor.ts`, `server/src/routes/sentiment.ts`, `SentimentMapPage.tsx`):**
  - Enforced neutral band `-0.2..+0.2` (`POSITIVE` / `NEUTRAL` / `NEGATIVE` + `Mixed`), seeded `48` distinct verbatim quotes across 6 Indian languages, added 30d trend and small-sample warnings (`n < 10`), and per-case sentiment display.
- **Fully Loaded Economics & Overload Rebalance (`server/src/routes/dashboard.ts`, `settings.ts`, `allocationService.ts`):**
  - Replaced naive `0.04%` metric with editable `economics_config` driving **Cost per ₹100 Recovered** (`₹3.73` total; Digital `₹0.38` vs Field `₹5.43`) and formula-based synthetic scale projections.
  - Added `Overloaded (>100%)` badges, same-city cluster Auto-balance eliminating all overloads, and `Needs more agents` capacity alerts.
- **Compliance & Consistency Fixes (`CompliancePage.tsx`, `SettingsPage.tsx`, `LeaderboardPage.tsx`):**
  - Fixed clipped decision row (scrollable list), updated terminology (`Policy pass rate`, `Violations reaching borrowers: 0 (all blocked)`, `Aligned with RBI fair-practice principles (rules configurable, simulated)`), added Settings regulatory verification note, switched weekly recovery target to last 7 simulated days, decoupled masked account numbers from case IDs, and documented scope on Leaderboard/Agent Progress.

## Phase 2 — Unseen Workflow Verification
- Verified CSV intake duplicate skipping & error reporting (`17 loaded / 3 duplicates skipped / 2 errors`), Haversine GPS distance flagging (`>500m`), Hindi voice/text note confirm flow with verbatim retention, PTP creation, `PAYMENT_PENDING -> HMAC webhook -> PAID` (+ bad sig `401`, replay `duplicate_ignored`), dispute SLA freeze, auto-balance + manual reassign, IndexedDB offline `X-Idempotency-Key` dedupe, strict 403 Agent/L2 cross-scope isolation, PII masking, and per-case Audit Trail badge.

## Phase 3 — Winning Differentiators (A–H)
- **Public Landing & Judge Mode (`LandingPage.tsx`, `JudgeTourOverlay.tsx`, `server/src/routes/public.ts`):** Live 3-stat hero, 7-step animated journey carousel, 1-click demo role launchers, 11-step interactive guided tour overlay across roles, and `Reset demo` button.
- **Public Borrower Self-Service Portal (`BorrowerPortalPage.tsx`, `server/src/routes/portal.ts`):** 6-language UI (`en/hi/mr/kn/gu/ta`), masked summary, UPI/Card checkout (`Pay now` -> webhook), Promise a date, Hardship soft-touch trigger, and Dispute creation—each logged to case events & audit chain.
- **Next-Best-Action Card (`Cases`, `AgentCaseDetailPage.tsx`, `ModelReviewPage.tsx`):** Action, IST timing, top 3 reasons, confidence, policy state, Manager `Accept` / `Override with Reason` persisted to `nba_overrides` feeding Model Review.
- **Agent Route Planner (`routePlannerService.ts`, `AgentRoutePage.tsx`):** Priority-weighted nearest-neighbour route planner strictly inside permitted IST hours with Leaflet polyline, travel duration, expected recovery, and live re-plan.
- **Executive Control Tower (`DashboardPage.tsx`):** Live daily briefing paragraph generated dynamically from real SQLite queries (optional `LLM_API_URL` hook), top priority risks, and recent settlements.
- **Regulator-Ready Case Dossier PDF (`dossierService.ts`):** Server-side PDFKit export with masked summary, compliance log, payment gateway/UTR history, verbatim borrower statements, and SHA-256 verification status.
- **Honest Impact Simulator (`ImpactSimulatorPage.tsx`):** Editable spreadsheet baseline vs RecoverIQ cohort comparison with visible formulas and clear `"Simulated on synthetic data"` labelling.
- **Enterprise Scale & Real Load Test (`ScalePage.tsx`, `scale.ts`, `server/scripts/loadTest.ts`):** Tenant -> Portfolio -> Region -> Branch hierarchy, production migration stack, 3-stage rollout, and measured 10,500-case / 20,001-audit-row benchmark (`loadTestReport.json` with production `dist/` path fallback).

## Phase 4 — Reliability, Security, PWA & Polish
- Auto-migrate + idempotent seed on boot; `/health` & `/api/health` returning DB status, uptime & entity counts; cold-start `"Warming up RecoverIQ server..."` backoff overlay; optional `KEEP_ALIVE_URL` ping.
- `bcrypt` password hashing, 24h JWT + `/api/auth/refresh`, strict CORS allowlist, Helmet referrer & CSP headers, rate limiting, Zod input validation, sanitized error responses, `.env.example`, `render.yaml`, `Dockerfile`.
- PWA manifest, maskable PNG icons, service worker `/sw.js`, `/offline.html` fallback, in-app install banner, Vite `manualChunks` splitting (`max chunk 395.82 kB`, zero chunk warnings), Indian formatting (`DD-MMM-YYYY`, `IST`, `₹` lakh/crore grouping), `404` page, reduced-motion CSS, and global synthetic footer.

## Phase 5 — Testing, Screenshots & Docs
- Expanded Vitest coverage to `10` test files / `31` unit & API tests (`npm test`).
- Built `e2e/demo.spec.ts` (`npm run test:e2e`), verified across 3 consecutive clean runs from fresh reset.
- Captured 10 visual screenshots in `/SCREENSHOTS/` and authored `README.md`, `DEMO_SCRIPT.md`, `CHANGELOG.md`, and `AUDIT_REPORT.md`.

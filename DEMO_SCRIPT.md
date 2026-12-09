# RecoverIQ — Pitch & Demo Scripts

> Tagline: **"One case. One trail. Full visibility."**
> Dataset note: Every metric shown during the walkthrough is computed live from our deterministic synthetic seed (`3,000` accounts, seed `20260512`).

---

## 1. Timed 5-Minute Live Judge Demo Script

| Time | Screen / Action | What to Say & Show |
|---|---|---|
| **0:00 – 0:30** | **Landing (`/`) & Reset** | *"Debt collection fails twice: spreadsheets ignore borrower dignity, and compliance violations trigger regulatory penalties. RecoverIQ brings one case, one audit trail, and full visibility."* Point to the 3 live tiles (`3,000 cases · ₹3.8Cr`, `0 violations reaching borrowers`, `6,000+ SHA-256 audit entries`), and the animated 7-stage case journey. Click **Launch Judge Mode** or enter **Executive** workspace. |
| **0:30 – 1:15** | **Control Tower (`/dashboard`)** | Show the **Control Tower Daily Briefing** auto-compiled from live queries: `60.1%` promise-kept rate (with configurable grace days), `₹5.6Cr` Overdue now vs `₹20.2Cr` Total outstanding, and **Cost per ₹100 Recovered (`₹3.73` fully loaded — Digital `₹0.38` vs Field `₹5.43`)**. Click *Assumptions* to prove no hidden magic numbers. |
| **1:15 – 2:00** | **Explainable Priority & Case Dossier (`/cases/:id`)** | Open a top priority case. Show **Risk (0–99)** separated from **Priority Rank (`Risk × Recoverable Value × Contactability × Policy`)**, top 5 diminishing-return reason codes, and the **Next-Best-Action card** (`Accept` or `Override with Reason` feeding Model Review). Click **Download Dossier PDF** to show the one-click regulator-ready case PDF. |
| **2:00 – 2:45** | **Compliance Gate & Workload Balancing (`/compliance`, `/allocation`)** | On Compliance, highlight `Violations reaching borrowers: 0 (all blocked)` and active RBI-aligned rules (`08:00–19:00 IST`, weekly caps, `DISPUTE_HOLD`, hardship soft-touch). Open `/nudges-payments` -> test sending at `21:00 IST` -> visibly blocked (`RBI_QUIET_HOURS`), then test `11:00 IST` -> generates a short link `/p/<code>`. Show `/allocation` **Auto-balance** eliminating >100% agent overloads inside the same city cluster. |
| **2:45 – 3:40** | **Borrower Portal (`/p/:code`) -> Webhook -> PAID + Agent PWA (`/agent`, `/agent/route`)** | Open the `/p/<code>` short link (no login). Toggle **Marathi / Hindi / Tamil**, pay via simulated UPI, and show `PAYMENT_PENDING` settling to `PAID` via **HMAC-SHA256 webhook** with receipt `RCPT-...`. Switch cleanly to **Agent 390px view**: `Priority Queue` vs `Care Queue` (hardship isolated), `On hold (dispute)`, and open **Plan My Day (`/agent/route`)** for the priority-weighted nearest-neighbour route inside permitted hours. |
| **3:40 – 4:30** | **Multilingual Sentiment & Tamper-Evident Audit (`/sentiment`, `/audit`)** | Open **Sentiment Map** showing Gujarat/Maharashtra/Karnataka mood splits (`48+` distinct quotes across 6 Indian languages) + offline GeoJSON vector layer. Open **Audit Trail**, click **Verify Integrity** (`~59 ms`), click **Demo: Tamper Row**, verify again -> SHA-256 pinpoints the exact altered sequence `#`, then click **Restore Chain**. |
| **4:30 – 5:00** | **Honest Simulator & Scale (`/simulator`, `/scale`)** | Close on **Impact Simulator** (`Simulated on synthetic data`) and **Scale Page**: Tenant -> Portfolio -> Region -> Branch hierarchy, production PostgreSQL/BullMQ/Gupshup/Razorpay adapter seams, and the **measured 10,500-case / 20,001-audit-row benchmark**. |

---

## 2. 90-Second Pitch Video Script

> **0:00–0:15 (Hook):** "Every day, Indian banks chase overdue EMIs across fragmented spreadsheets—risking RBI fair-practice breaches and blind field costs. Meet **RecoverIQ**: *One case. One trail. Full visibility.*"
> **0:15–0:35 (Scoring & Care Routing):** "Instead of black-box scores stuck at 100, RecoverIQ computes bounded risk and priority with transparent reason codes. Hardship borrowers—detected even from Hindi, Marathi, or Tamil voice notes—move automatically into a soft-touch Care Queue, never field chase."
> **0:35–0:55 (Compliance Gate & Borrower Portal):** "Every SMS, WhatsApp nudge, call, or visit hits one Compliance-as-Code gate: quiet hours, weekly caps, consent, dispute freeze. Result? **Zero violations reaching borrowers.** Borrowers get a six-language short link `/p/<code>` to pay, promise a date, or flag hardship."
> **0:55–1:15 (Webhook Safety & Audit Chain):** "Payments stay `PAYMENT_PENDING` until an HMAC-signed gateway webhook settles them idempotently to `PAID`. Every action appends to a SHA-256 tamper-evident ledger verified in milliseconds—and exports as a regulator-ready PDF dossier."
> **1:15–1:30 (Close):** "Role-scoped, offline-ready for 390px field phones, tested to 10,500 cases. **RecoverIQ** makes debt recovery both humane and provably compliant."

---

## 3. Top 15 Judge Questions & Honest Answers

1. **Q: What is real vs mocked right now?**
   *A:* Scoring, priority ranking, Next-Best-Action, Compliance Engine, PTP lifecycle, HMAC webhook verification, SHA-256 audit ledger, RBAC 403 row isolation, AES-256-GCM PII encryption, route planner, PDF dossier, and 10.5k load benchmark are all **real**. External Gupshup WhatsApp BSP, Razorpay live bank switch, Whisper STT, and borrower data are **simulated/synthetic** behind clean adapter interfaces.
2. **Q: Why does a 21:00 WhatsApp nudge fail even for a high-risk default?**
   *A:* By design. Compliance runs deterministically *before* every dispatch (`checkAndLogCompliance`). An unpermitted attempt is logged in audit and blocked at zero borrower contact.
3. **Q: Can an agent mark a loan PAID directly after collecting cash/UPI?**
   *A:* Never. User/agent initiation only moves a case to `PAYMENT_PENDING` (`canTransitionCaseStatus` rejects `USER_ACTION -> PAID`). Only a verified HMAC-SHA256 webhook transitions the state to `PAID`.
4. **Q: Why separate Risk Score from Priority Score?**
   *A:* A 150-DPD ₹5,000 non-contactable account has high *risk* of non-recovery, whereas an 18-DPD ₹90,000 consented cooperative account has higher *expected recoverable priority* per rupee of collector effort.
5. **Q: How do you avoid risk scores saturating at 100?**
   *A:* We use square-root diminishing returns on DPD and missed EMIs plus a calibrated logistic prior capped gently (`0–99` across all 3,000 seeded cases, `0%` saturated at 100).
6. **Q: How is PII protected if someone views the database or network tab?**
   *A:* Account numbers, phones, and street addresses are AES-256-GCM encrypted at rest; list/detail/CSV endpoints return masked strings (`XXXX-XXXX-1234`) unless an authorized role triggers an explicitly audit-logged PII Unmask action.
7. **Q: What happens when a field agent loses internet in a basement or rural pin code?**
   *A:* The 390px Field PWA caches the worklist and queues GPS check-ins, notes, and promises into IndexedDB with unique `X-Idempotency-Key` headers. Sync replay guarantees zero duplicate records even if retried twice.
8. **Q: How do you prove nobody altered the audit log retroactively?**
   *A:* Each row stores `SHA-256(seq + prev_hash + payload)`. Altering any historical row breaks the chain at its exact sequence number (`Demo: Tamper Row` demonstrates pinpointing the exact row in ~59 ms; 20,000 rows verify under 3 seconds).
9. **Q: Why did your cost tile show ₹3.73 per ₹100 instead of 0.04%?**
   *A:* Earlier naive digital-only unit math ignored field salaries, travel, calling, messaging, and platform overhead. Now `/dashboard` computes a fully loaded Cost per ₹100 recovered with editable assumptions visible to finance teams.
10. **Q: Why are 60.1% promise-kept rates highlighted with `n >= 5`?**
    *A:* Under small samples (e.g., an agent with 2 resolved promises), percentages mislead (`0%` or `100%`). We display `"Insufficient data"` whenever resolved commitments `n < 5`, and count configurable grace days (`promiseGraceDays = 2`) before flipping overdue promises to `BROKEN`.
11. **Q: Is the Impact Simulator claiming guaranteed ROI?**
    *A:* No. Every tile on `/simulator` uses editable assumptions against our synthetic cohort and is explicitly badged `"Simulated on synthetic data"` with visible math formulas.
12. **Q: How does RBI compliance stay accurate if circulars change?**
    *A:* Quiet hours, weekly caps, hardship rules, and dispute SLAs live in `system_config` editable under Settings with an explicit advisory note to validate rules against current RBI Master Directions before production cutover.
13. **Q: Why SQLite instead of PostgreSQL for the hackathon?**
    *A:* Single-file SQLite (`better-sqlite3` WAL) boots reliably with zero external DB hosting issues, handles 10,500+ cases comfortably in benchmarks, and isolates cleanly behind our repository/query layer for PostgreSQL migration in Stage 2.
14. **Q: How fast is your map when tile servers block localhost or go offline?**
    *A:* Every Leaflet map renders a bundled India States GeoJSON vector layer locally plus a `tileerror` listener, alongside strict-origin referrer headers and key-free Esri Gray Canvas (or CARTO with `VITE_CARTO_API_KEY`). Error tiles never break the UI.
15. **Q: How do we switch out the mocked adapters when integrating a real NBFC?**
    *A:* Implement the TypeScript interfaces in `server/src/adapters/` (`messaging.ts`, `paymentGateway.ts`, `insightExtractor.ts`) pointing to Gupshup, Razorpay, and a CBS/LMS CDC stream—zero changes required in compliance, audit, or workflow state machines.

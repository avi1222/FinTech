import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { fileURLToPath } from 'url';
import { getDb } from '../db/connection.js';
import { authenticate, buildCaseScopeSql, requireRole, type AuthedRequest } from '../middleware/auth.js';

const router = Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

router.get(
  '/overview',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (_req: AuthedRequest, res) => {
    const db = getDb();
    const user = _req.user!;
    const scope = buildCaseScopeSql(user, 'c');

    // Real Hierarchy Rollup: Tenant -> Portfolio -> Region -> Branch (City)
    const branches = db
      .prepare(
        `SELECT
          c.state as region,
          c.city as branch,
          COUNT(*) as casesCount,
          SUM(CASE WHEN c.status = 'PAID' THEN 1 ELSE 0 END) as paidCount,
          SUM(c.overdue_amount) as overdueInr,
          SUM(c.outstanding_amount) as outstandingInr,
          COALESCE((SELECT SUM(pa.amount) FROM payment_attempts pa JOIN cases c2 ON c2.id = pa.case_id WHERE pa.status = 'CAPTURED' AND c2.state = c.state AND c2.city = c.city), 0) as recoveredInr,
          COUNT(DISTINCT c.assigned_agent_id) as agentsCount
         FROM cases c
         WHERE (${scope.sql})
         GROUP BY c.state, c.city
         ORDER BY c.state, casesCount DESC`
      )
      .all(...scope.params) as Array<{
      region: string;
      branch: string;
      casesCount: number;
      paidCount: number;
      overdueInr: number;
      outstandingInr: number;
      recoveredInr: number;
      agentsCount: number;
    }>;

    const portfolios = db
      .prepare(
        `SELECT
          c.loan_type as portfolio,
          COUNT(*) as casesCount,
          SUM(CASE WHEN c.status = 'PAID' THEN 1 ELSE 0 END) as paidCount,
          SUM(c.outstanding_amount) as outstandingInr,
          COALESCE((SELECT SUM(pa.amount) FROM payment_attempts pa JOIN cases c2 ON c2.id = pa.case_id WHERE pa.status = 'CAPTURED' AND c2.loan_type = c.loan_type AND (${buildCaseScopeSql(user, 'c2').sql})), 0) as recoveredInr
         FROM cases c
         WHERE (${scope.sql})
         GROUP BY c.loan_type`
      )
      .all(...scope.params, ...scope.params);

    const regionsMap = new Map<
      string,
      {
        region: string;
        casesCount: number;
        paidCount: number;
        outstandingInr: number;
        recoveredInr: number;
        agentsCount: number;
        branches: typeof branches;
      }
    >();

    for (const b of branches) {
      const existing = regionsMap.get(b.region) || {
        region: b.region,
        casesCount: 0,
        paidCount: 0,
        outstandingInr: 0,
        recoveredInr: 0,
        agentsCount: 0,
        branches: [],
      };
      existing.casesCount += b.casesCount;
      existing.paidCount += b.paidCount;
      existing.outstandingInr += b.outstandingInr;
      existing.recoveredInr += b.recoveredInr;
      existing.agentsCount += b.agentsCount;
      existing.branches.push(b);
      regionsMap.set(b.region, existing);
    }

    const candidatePaths = [
      path.resolve(__dirname, '../data/loadTestReport.json'),
      path.resolve(__dirname, '../../src/data/loadTestReport.json'),
      path.resolve(process.cwd(), 'src/data/loadTestReport.json'),
      path.resolve(process.cwd(), 'server/src/data/loadTestReport.json'),
    ];
    let loadTestReport: Record<string, unknown> | null = null;
    for (const candidate of candidatePaths) {
      if (fs.existsSync(candidate)) {
        loadTestReport = JSON.parse(fs.readFileSync(candidate, 'utf8')) as Record<string, unknown>;
        break;
      }
    }

    const scopeLabel =
      user.role === 'EXECUTIVE'
        ? 'All Regions (5 States)'
        : `Scoped Read-Only: ${user.regionStates.join(' + ') || user.state || 'Assigned Region'}`;

    res.json({
      scope: {
        role: user.role,
        readOnly: user.role !== 'EXECUTIVE',
        label: scopeLabel,
      },
      tenant: {
        name:
          user.role === 'EXECUTIVE'
            ? 'RecoverIQ Partner NBFC (Pilot Tenant)'
            : `RecoverIQ Partner NBFC (${user.regionStates.join(' + ') || user.state})`,
        totalCases: branches.reduce((s, b) => s + b.casesCount, 0),
        totalRegions: regionsMap.size,
        totalBranches: branches.length,
      },
      portfolios,
      regions: Array.from(regionsMap.values()),
      architecture: {
        currentStack: [
          { layer: 'Database', tech: 'SQLite (better-sqlite3 WAL)', role: 'Single-node zero-setup ledger' },
          { layer: 'API & Auth', tech: 'Express + JWT + RBAC', role: 'Row-level buildCaseScopeSql + HMAC webhooks' },
          { layer: 'Messaging & Pay', tech: 'Adapter interfaces (Mock)', role: 'Gupshup/Razorpay drop-in seams' },
          { layer: 'Offline Sync', tech: 'IndexedDB + X-Idempotency-Key', role: 'Exactly-once PWA replay' },
        ],
        productionPath: [
          { layer: 'Database', tech: 'PostgreSQL 16 + Citus / Read Replicas', role: 'Multi-tenant partitioning & RLS' },
          { layer: 'Workers & Queue', tech: 'BullMQ + Redis Cluster', role: 'Async nudge fan-out, PTP sweeps, PDF jobs' },
          { layer: 'Object Storage', tech: 'S3 / GCS (WORM Bucket)', role: 'Signed Dossier PDFs & audit archive' },
          { layer: 'Integrations', tech: 'CBS/LMS CDC, Gupshup BSP, Razorpay Live, OpenTelemetry', role: 'Real-time bank core & observability' },
        ],
      },
      rolloutStages: [
        { stage: 'Stage 1: Pilot', timeline: 'Weeks 1–4', scope: '1–2 Cities, 3,000 accounts, Shadow compliance + human-in-loop Model Review' },
        { stage: 'Stage 2: Regional', timeline: 'Months 2–3', scope: '5 States, 50,000 accounts, Postgres + Redis workers + live WhatsApp BSP' },
        { stage: 'Stage 3: National', timeline: 'Months 4–6', scope: 'Pan-India multi-tenant, 250,000+ accounts, CBS CDC + DR read replicas' },
      ],
      loadTestReport,
    });
  }
);

export default router;

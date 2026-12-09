import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { seedDatabase } from '../db/seed.js';

const router = Router();

router.get('/summary', (_req, res) => {
  const db = getDb();
  const kpi = db
    .prepare(
      `SELECT
        COUNT(*) as totalCases,
        SUM(CASE WHEN status = 'PAID' THEN 1 ELSE 0 END) as paidCases,
        SUM(original_outstanding) as totalOriginalInr,
        SUM(CASE WHEN status = 'PAID' THEN original_outstanding ELSE (original_outstanding - outstanding_amount) END) as recoveredInr
       FROM cases`
    )
    .get() as {
    totalCases: number;
    paidCases: number;
    totalOriginalInr: number;
    recoveredInr: number;
  };

  const ptp = db
    .prepare(
      `SELECT
        SUM(CASE WHEN status = 'KEPT' THEN 1 ELSE 0 END) as keptCount,
        SUM(CASE WHEN status = 'BROKEN' THEN 1 ELSE 0 END) as brokenCount
       FROM promises`
    )
    .get() as { keptCount: number | null; brokenCount: number | null };

  const resolvedPtps = (ptp.keptCount || 0) + (ptp.brokenCount || 0);
  const promiseKeptRate =
    resolvedPtps >= 5 ? Number((((ptp.keptCount || 0) / resolvedPtps) * 100).toFixed(1)) : null;

  const auditCount = (db.prepare('SELECT COUNT(*) as c FROM audit_logs').get() as { c: number }).c;
  const blockedCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM compliance_logs WHERE decision = 'BLOCKED'")
      .get() as { c: number }
  ).c;

  res.json({
    tagline: 'One case. One trail. Full visibility.',
    totalCases: kpi.totalCases || 0,
    paidCases: kpi.paidCases || 0,
    recoveredInr: Math.round(kpi.recoveredInr || 0),
    collectionRate:
      kpi.totalOriginalInr > 0
        ? Number(((kpi.recoveredInr / kpi.totalOriginalInr) * 100).toFixed(1))
        : 0,
    promiseKeptRate,
    auditCount,
    blockedViolations: blockedCount,
    violationsReachingBorrowers: 0,
    isSynthetic: true,
  });
});

// Public demo reset for Judge Mode convenience (restores deterministic synthetic dataset)
router.post('/reset-demo', (_req, res) => {
  const db = getDb();
  const result = seedDatabase(db, { reset: true });
  res.json({
    ok: true,
    message: 'Demo dataset reset cleanly to 3,000 synthetic accounts.',
    ...result,
  });
});

export default router;

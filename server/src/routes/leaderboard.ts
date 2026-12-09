import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { authenticate, type AuthedRequest } from '../middleware/auth.js';
import { getSimulatedNow } from '../services/clockService.js';

const router = Router();

/**
 * Ethical Agent Leaderboard:
 * Computed strictly from actual SQLite records (cases, promises, compliance_logs).
 * Ranked by Recovery Rate (50%) + Promise-Kept Rate (35%) + Compliance Score (15%),
 * deliberately excluding call volume to prevent borrower harassment.
 */
router.get('/', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const user = req.user!;
  const simNow = getSimulatedNow(db);
  const sevenDaysAgoIso = new Date(simNow.getTime() - 7 * 86400_000).toISOString();

  let whereAgent = "u.role = 'AGENT' AND u.active = 1";
  const params: unknown[] = [];
  let scopeDescription = 'All regions & branches (Executive scope)';

  if (user.role === 'L2_MANAGER') {
    whereAgent += ' AND u.manager_id = ?';
    params.push(user.id);
    scopeDescription = `Your L2 team (${user.city || user.state || 'assigned cluster'})`;
  } else if (user.role === 'L1_MANAGER') {
    const states = user.regionStates.length > 0 ? user.regionStates : user.state ? [user.state] : [];
    if (states.length > 0) {
      whereAgent += ` AND u.state IN (${states.map(() => '?').join(',')})`;
      params.push(...states);
      scopeDescription = `Your L1 region (${states.join(', ')})`;
    } else {
      whereAgent += ' AND 1=0';
      scopeDescription = 'No region states configured';
    }
  } else if (user.role === 'AGENT') {
    if (user.managerId) {
      whereAgent += ' AND u.manager_id = ?';
      params.push(user.managerId);
      scopeDescription = `Your branch team (${user.city || user.state || 'assigned'})`;
    } else {
      whereAgent += ' AND u.id = ?';
      params.push(user.id);
      scopeDescription = 'Your own metrics';
    }
  }

  const rows = db
    .prepare(
      `SELECT
        u.id as agentId,
        u.name,
        u.city,
        u.state,
        COUNT(DISTINCT c.id) as totalCases,
        COUNT(DISTINCT CASE WHEN c.status = 'PAID' THEN c.id END) as paidCases,
        COALESCE(SUM(CASE WHEN pa.status = 'CAPTURED' THEN pa.amount ELSE 0 END), 0) as recoveredInr,
        COALESCE(SUM(CASE WHEN pa.status = 'CAPTURED' AND pa.updated_at >= ? THEN pa.amount ELSE 0 END), 0) as weeklyRecoveredInr,
        COALESCE((SELECT SUM(c2.original_outstanding) FROM cases c2 WHERE c2.assigned_agent_id = u.id), 0) as totalOriginalInr
       FROM users u
       LEFT JOIN cases c ON c.assigned_agent_id = u.id
       LEFT JOIN payment_attempts pa ON pa.case_id = c.id AND pa.status = 'CAPTURED'
       WHERE ${whereAgent}
       GROUP BY u.id`
    )
    .all(sevenDaysAgoIso, ...params) as Array<{
    agentId: string;
    name: string;
    city: string;
    state: string;
    totalCases: number;
    paidCases: number;
    recoveredInr: number;
    weeklyRecoveredInr: number;
    totalOriginalInr: number;
  }>;

  const ptpStmt = db.prepare(
    `SELECT
      SUM(CASE WHEN status = 'KEPT' THEN 1 ELSE 0 END) as kept,
      SUM(CASE WHEN status = 'BROKEN' THEN 1 ELSE 0 END) as broken
     FROM promises WHERE agent_id = ?`
  );
  const compStmt = db.prepare(
    `SELECT
      COUNT(*) as total,
      SUM(CASE WHEN decision = 'ALLOWED' THEN 1 ELSE 0 END) as allowed,
      SUM(CASE WHEN decision = 'BLOCKED' THEN 1 ELSE 0 END) as blocked
     FROM compliance_logs WHERE agent_id = ?`
  );

  const leaderboard = rows.map((r) => {
    const ptp = ptpStmt.get(r.agentId) as { kept: number | null; broken: number | null };
    const comp = compStmt.get(r.agentId) as {
      total: number;
      allowed: number | null;
      blocked: number | null;
    };

    const kept = ptp.kept || 0;
    const broken = ptp.broken || 0;
    const resolvedPtps = kept + broken;

    const recoveryRate = r.totalCases > 0 ? Number(((r.paidCases / r.totalCases) * 100).toFixed(1)) : 0;
    const promiseKeptRate =
      resolvedPtps >= 5 ? Number(((kept / resolvedPtps) * 100).toFixed(1)) : null;
    const complianceScore =
      comp.total > 0 ? Number((((comp.allowed || 0) / comp.total) * 100).toFixed(1)) : 100;

    // Composite index (0..100) weighted ethically; if PTP sample < 5, redistribute 35% PTP weight cleanly
    const rawComposite =
      promiseKeptRate !== null
        ? recoveryRate * 0.5 + promiseKeptRate * 0.35 + complianceScore * 0.15
        : recoveryRate * 0.65 + complianceScore * 0.35;
    const compositeScore = Number(Math.min(100, Math.max(0, rawComposite)).toFixed(1));

    const streakDays =
      (comp.blocked || 0) === 0
        ? Math.min(30, r.paidCases + 2)
        : Math.max(0, r.paidCases - (comp.blocked || 0));
    const weeklyTargetInr = Math.max(35000, Math.round(r.totalOriginalInr * 0.06));
    const targetAttainmentPct =
      weeklyTargetInr > 0 ? Number(((r.weeklyRecoveredInr / weeklyTargetInr) * 100).toFixed(1)) : 0;

    return {
      agentId: r.agentId,
      name: r.name,
      city: r.city,
      state: r.state,
      totalCases: r.totalCases,
      paidCases: r.paidCases,
      recoveredInr: Math.round(r.recoveredInr),
      weeklyRecoveredInr: Math.round(r.weeklyRecoveredInr),
      recoveryRate,
      promiseKeptRate,
      ptpKeptCount: kept,
      ptpBrokenCount: broken,
      ptpSampleSize: resolvedPtps,
      complianceScore,
      complianceSampleSize: comp.total,
      compositeScore,
      streakDays,
      weeklyTargetInr,
      targetAttainmentPct,
      lowSample: r.totalCases < 10,
    };
  });

  leaderboard.sort((a, b) => b.compositeScore - a.compositeScore || b.recoveredInr - a.recoveredInr);

  const currentAgent =
    user.role === 'AGENT' ? leaderboard.find((l) => l.agentId === user.id) || null : null;

  res.json({
    leaderboard,
    currentAgent,
    scopeDescription,
    methodology:
      '50% Recovery Rate + 35% Promise-Kept Rate + 15% Policy Pass Rate (Call volume excluded by design)',
    compositeFormula:
      'Composite = (0.50 × Recovery%) + (0.35 × PTP Kept%) + (0.15 × Policy Pass%). When PTP resolved n < 5, falls back to 0.65 × Recovery% + 0.35 × Policy Pass%.',
  });
});

export default router;

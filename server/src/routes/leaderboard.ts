import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { authenticate, type AuthedRequest } from '../middleware/auth.js';

const router = Router();

/**
 * Ethical Agent Leaderboard:
 * Computed strictly from actual SQLite records (cases, payment_attempts, promises, compliance_logs).
 * Ranked by Recovery Rate (50%) + Promise-Kept Rate (35%) + Compliance Score (15%),
 * deliberately excluding call volume to prevent borrower harassment.
 */
router.get('/', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const user = req.user!;

  let whereAgent = "u.role = 'AGENT' AND u.active = 1";
  const params: unknown[] = [];

  if (user.role === 'L2_MANAGER') {
    whereAgent += ' AND u.manager_id = ?';
    params.push(user.id);
  } else if (user.role === 'L1_MANAGER') {
    const states = user.regionStates.length > 0 ? user.regionStates : user.state ? [user.state] : [];
    if (states.length > 0) {
      whereAgent += ` AND u.state IN (${states.map(() => '?').join(',')})`;
      params.push(...states);
    } else {
      whereAgent += ' AND 1=0';
    }
  } else if (user.role === 'AGENT' && user.managerId) {
    // Agents see their team + peers in same state for motivation, plus their own highlighted row
    whereAgent += ' AND u.state = ?';
    params.push(user.state);
  }

  const rows = db
    .prepare(
      `SELECT
        u.id as agentId,
        u.name,
        u.city,
        u.state,
        COUNT(c.id) as totalCases,
        SUM(CASE WHEN c.status = 'PAID' THEN 1 ELSE 0 END) as paidCases,
        COALESCE(SUM(CASE WHEN c.status = 'PAID' THEN c.original_outstanding ELSE (c.original_outstanding - c.outstanding_amount) END), 0) as recoveredInr,
        COALESCE(SUM(c.original_outstanding), 0) as totalOriginalInr
       FROM users u
       LEFT JOIN cases c ON c.assigned_agent_id = u.id
       WHERE ${whereAgent}
       GROUP BY u.id`
    )
    .all(...params) as Array<{
    agentId: string;
    name: string;
    city: string;
    state: string;
    totalCases: number;
    paidCases: number;
    recoveredInr: number;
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
    const promiseKeptRate = resolvedPtps > 0 ? Number(((kept / resolvedPtps) * 100).toFixed(1)) : 100;
    const complianceScore =
      comp.total > 0 ? Number((((comp.allowed || 0) / comp.total) * 100).toFixed(1)) : 100;

    // Composite index (0..100) weighted ethically
    const compositeScore = Number(
      (recoveryRate * 0.5 + promiseKeptRate * 0.35 + complianceScore * 0.15).toFixed(1)
    );

    // Streak days derived from zero-violation compliance + paid count (deterministic from DB data)
    const streakDays = (comp.blocked || 0) === 0 ? Math.min(30, r.paidCases + 2) : Math.max(0, r.paidCases - (comp.blocked || 0));
    const weeklyTargetInr = Math.max(50000, Math.round(r.totalOriginalInr * 0.18));

    return {
      agentId: r.agentId,
      name: r.name,
      city: r.city,
      state: r.state,
      totalCases: r.totalCases,
      paidCases: r.paidCases,
      recoveredInr: Math.round(r.recoveredInr),
      recoveryRate,
      promiseKeptRate,
      ptpSampleSize: resolvedPtps,
      complianceScore,
      complianceSampleSize: comp.total,
      compositeScore,
      streakDays,
      weeklyTargetInr,
    };
  });

  leaderboard.sort((a, b) => b.compositeScore - a.compositeScore || b.recoveredInr - a.recoveredInr);

  const currentAgent =
    user.role === 'AGENT' ? leaderboard.find((l) => l.agentId === user.id) || null : null;

  res.json({
    leaderboard,
    currentAgent,
    methodology:
      '50% Recovery Rate + 35% Promise-Kept Rate + 15% Compliance Score (Call volume excluded by design)',
  });
});

export default router;

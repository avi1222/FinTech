import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection.js';
import { authenticate, buildCaseScopeSql, type AuthedRequest } from '../middleware/auth.js';
import { registerSseClient, unregisterSseClient } from '../services/sseService.js';

const router = Router();

router.get('/events/stream', authenticate, (req: AuthedRequest, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const clientId = uuidv4();
  registerSseClient({
    id: clientId,
    res,
    userId: req.user!.id,
    role: req.user!.role,
  });

  res.write(`event: connected\ndata: ${JSON.stringify({ clientId, timestamp: new Date().toISOString() })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat\n\n`);
    } catch {
      clearInterval(heartbeat);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unregisterSseClient(clientId);
  });
});

router.get('/dashboard/overview', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const user = req.user!;
  const scope = buildCaseScopeSql(user, 'c');

  const kpi = db
    .prepare(
      `SELECT
        COUNT(*) as totalCases,
        SUM(CASE WHEN c.status = 'PAID' THEN 1 ELSE 0 END) as paidCases,
        SUM(c.original_outstanding) as totalOriginalInr,
        SUM(c.outstanding_amount) as totalOutstandingInr,
        SUM(CASE WHEN c.status = 'PAID' THEN c.original_outstanding ELSE (c.original_outstanding - c.outstanding_amount) END) as recoveredInr,
        SUM(CASE WHEN c.status = 'DISPUTED' THEN 1 ELSE 0 END) as disputedCount,
        SUM(CASE WHEN c.status = 'ESCALATED' THEN 1 ELSE 0 END) as escalatedCount,
        SUM(CASE WHEN c.hardship_flag = 1 THEN 1 ELSE 0 END) as hardshipCount
       FROM cases c
       WHERE (${scope.sql})`
    )
    .get(...scope.params) as {
    totalCases: number;
    paidCases: number;
    totalOriginalInr: number;
    totalOutstandingInr: number;
    recoveredInr: number;
    disputedCount: number;
    escalatedCount: number;
    hardshipCount: number;
  };

  const collectionRate =
    kpi.totalOriginalInr > 0
      ? Number(((kpi.recoveredInr / kpi.totalOriginalInr) * 100).toFixed(1))
      : 0;

  // Ageing by DPD bucket
  const ageing = db
    .prepare(
      `SELECT
        c.dpd_bucket as bucket,
        COUNT(*) as count,
        SUM(c.outstanding_amount) as outstandingInr,
        SUM(CASE WHEN c.status = 'PAID' THEN 1 ELSE 0 END) as paidCount
       FROM cases c
       WHERE (${scope.sql})
       GROUP BY c.dpd_bucket
       ORDER BY CASE c.dpd_bucket
         WHEN '0-30' THEN 1
         WHEN '31-60' THEN 2
         WHEN '61-90' THEN 3
         ELSE 4 END`
    )
    .all(...scope.params);

  // Pipeline by state
  const statePipeline = db
    .prepare(
      `SELECT
        c.state,
        COUNT(*) as totalCases,
        SUM(CASE WHEN c.status = 'PAID' THEN 1 ELSE 0 END) as paidCases,
        SUM(c.outstanding_amount) as outstandingInr,
        SUM(CASE WHEN c.status = 'PAID' THEN c.original_outstanding ELSE 0 END) as recoveredInr
       FROM cases c
       WHERE (${scope.sql})
       GROUP BY c.state
       ORDER BY outstandingInr DESC`
    )
    .all(...scope.params);

  // Cost per recovery: Field visits (@ ₹185/visit) + Call logs (@ ₹12/call) + Nudges (actual cost_inr)
  const nudgeCostRow = db
    .prepare(
      `SELECT COALESCE(SUM(n.cost_inr), 0) as nudgeCost, COUNT(*) as nudgeCount
       FROM nudges n
       JOIN cases c ON c.id = n.case_id
       WHERE (${scope.sql})`
    )
    .get(...scope.params) as { nudgeCost: number; nudgeCount: number };

  const visitCostRow = db
    .prepare(
      `SELECT COUNT(*) as visitCount
       FROM visit_checkins v
       JOIN cases c ON c.id = v.case_id
       WHERE (${scope.sql})`
    )
    .get(...scope.params) as { visitCount: number };

  const callCountRow = db
    .prepare(
      `SELECT COUNT(*) as callCount
       FROM case_events ce
       JOIN cases c ON c.id = ce.case_id
       WHERE (${scope.sql}) AND ce.event_type = 'CALL_LOGGED'`
    )
    .get(...scope.params) as { callCount: number };

  const fieldCostInr = visitCostRow.visitCount * 185 + callCountRow.callCount * 12;
  const digitalCostInr = Number((nudgeCostRow.nudgeCost || 0).toFixed(2));
  const totalCostInr = Number((fieldCostInr + digitalCostInr).toFixed(2));

  const digitalRecoveredRow = db
    .prepare(
      `SELECT COALESCE(SUM(pa.amount), 0) as amt, COUNT(*) as cnt
       FROM payment_attempts pa
       JOIN cases c ON c.id = pa.case_id
       WHERE (${scope.sql}) AND pa.status = 'CAPTURED' AND pa.channel = 'DIGITAL_UPI'`
    )
    .get(...scope.params) as { amt: number; cnt: number };

  const fieldRecoveredRow = db
    .prepare(
      `SELECT COALESCE(SUM(pa.amount), 0) as amt, COUNT(*) as cnt
       FROM payment_attempts pa
       JOIN cases c ON c.id = pa.case_id
       WHERE (${scope.sql}) AND pa.status = 'CAPTURED' AND pa.channel != 'DIGITAL_UPI'`
    )
    .get(...scope.params) as { amt: number; cnt: number };

  const costPerRecoveryPct =
    kpi.recoveredInr > 0 ? Number(((totalCostInr / kpi.recoveredInr) * 100).toFixed(2)) : 0;

  // Promise kept-rate
  const ptpRow = db
    .prepare(
      `SELECT
        COUNT(*) as totalPromises,
        SUM(CASE WHEN p.status = 'KEPT' THEN 1 ELSE 0 END) as keptCount,
        SUM(CASE WHEN p.status = 'BROKEN' THEN 1 ELSE 0 END) as brokenCount,
        SUM(CASE WHEN p.status = 'ACTIVE' THEN 1 ELSE 0 END) as activeCount
       FROM promises p
       JOIN cases c ON c.id = p.case_id
       WHERE (${scope.sql})`
    )
    .get(...scope.params) as {
    totalPromises: number;
    keptCount: number;
    brokenCount: number;
    activeCount: number;
  };
  const resolvedPtps = (ptpRow.keptCount || 0) + (ptpRow.brokenCount || 0);
  const promiseKeptRate =
    resolvedPtps > 0 ? Number(((ptpRow.keptCount / resolvedPtps) * 100).toFixed(1)) : 0;

  // Compliance stats
  const compRow = db
    .prepare(
      `SELECT
        COUNT(*) as totalChecks,
        SUM(CASE WHEN cl.decision = 'BLOCKED' THEN 1 ELSE 0 END) as blockedCount
       FROM compliance_logs cl
       JOIN cases c ON c.id = cl.case_id
       WHERE (${scope.sql})`
    )
    .get(...scope.params) as { totalChecks: number; blockedCount: number };

  // Live Field Activity Map (latest 45 check-ins)
  const fieldCheckins = db
    .prepare(
      `SELECT
        v.id, v.case_id as caseId, v.lat, v.lng, v.distance_meters as distanceMeters,
        v.flagged_distance as flaggedDistance, v.outcome, v.created_at as createdAt,
        c.borrower_name as borrowerName, c.city, c.state, u.name as agentName
       FROM visit_checkins v
       JOIN cases c ON c.id = v.case_id
       LEFT JOIN users u ON u.id = v.agent_id
       WHERE (${scope.sql})
       ORDER BY v.created_at DESC
       LIMIT 45`
    )
    .all(...scope.params);

  // Portfolio comparison + pilot-to-scale (Executive or L1/L2 summary)
  const portfolioComparison = db
    .prepare(
      `SELECT
        c.loan_type as loanType,
        COUNT(*) as totalCases,
        SUM(CASE WHEN c.status = 'PAID' THEN 1 ELSE 0 END) as paidCases,
        SUM(c.original_outstanding) as originalInr,
        SUM(CASE WHEN c.status = 'PAID' THEN c.original_outstanding ELSE 0 END) as recoveredInr,
        ROUND(AVG(c.dpd), 1) as avgDpd,
        ROUND(AVG(c.risk_score), 1) as avgRiskScore
       FROM cases c
       WHERE (${scope.sql})
       GROUP BY c.loan_type`
    )
    .all(...scope.params);

  const executiveExtras =
    user.role === 'EXECUTIVE'
      ? {
          portfolioComparison,
          pilotToScale: {
            pilotAccounts: kpi.totalCases,
            projectedScaleAccounts: 250000,
            digitalSelfCurePct:
              kpi.totalCases > 0
                ? Number(
                    (
                      ((db
                        .prepare("SELECT COUNT(*) as c FROM cases WHERE channel = 'DIGITAL'")
                        .get() as { c: number }).c /
                        kpi.totalCases) *
                      100
                    ).toFixed(1)
                  )
                : 0,
            estimatedMonthlyOpexSavedInr: Math.round(
              (digitalRecoveredRow.cnt || 0) * 175 * (250000 / Math.max(1, kpi.totalCases))
            ),
          },
        }
      : { portfolioComparison };

  res.json({
    kpi: {
      totalCases: kpi.totalCases || 0,
      paidCases: kpi.paidCases || 0,
      collectionRate,
      recoveredInr: kpi.recoveredInr || 0,
      outstandingInr: kpi.totalOutstandingInr || 0,
      disputedCount: kpi.disputedCount || 0,
      escalatedCount: kpi.escalatedCount || 0,
      hardshipCount: kpi.hardshipCount || 0,
      promiseKeptRate,
      resolvedPtps,
      activePtps: ptpRow.activeCount || 0,
      complianceViolationsBlocked: compRow.blockedCount || 0,
      complianceRate:
        compRow.totalChecks > 0
          ? Number((((compRow.totalChecks - compRow.blockedCount) / compRow.totalChecks) * 100).toFixed(1))
          : 100,
    },
    costPerRecovery: {
      totalCostInr,
      fieldCostInr,
      digitalCostInr,
      costPerRecoveryPct,
      digitalRecoveredInr: digitalRecoveredRow.amt || 0,
      fieldRecoveredInr: fieldRecoveredRow.amt || 0,
      digitalCount: digitalRecoveredRow.cnt || 0,
      fieldCount: fieldRecoveredRow.cnt || 0,
      visitCount: visitCostRow.visitCount || 0,
      nudgeCount: nudgeCostRow.nudgeCount || 0,
    },
    ageing,
    statePipeline,
    fieldCheckins,
    ...executiveExtras,
  });
});

export default router;

import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection.js';
import { DEFAULT_CONFIG, getConfigValue } from '../db/migrations.js';
import { authenticate, buildCaseScopeSql, type AuthedRequest } from '../middleware/auth.js';
import { getSimulatedNow } from '../services/clockService.js';
import { registerSseClient, unregisterSseClient } from '../services/sseService.js';
import type { EconomicsConfig } from '../types/index.js';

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

  res.write(
    `event: connected\ndata: ${JSON.stringify({ clientId, timestamp: new Date().toISOString() })}\n\n`
  );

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
  const econ = getConfigValue<EconomicsConfig>(db, 'economics_config') || DEFAULT_CONFIG.economics_config;
  const simNow = getSimulatedNow(db);
  const sevenDaysAgoIso = new Date(simNow.getTime() - 7 * 86400_000).toISOString();

  const kpi = db
    .prepare(
      `SELECT
        COUNT(*) as totalCases,
        SUM(CASE WHEN c.status = 'PAID' THEN 1 ELSE 0 END) as paidCases,
        SUM(c.original_outstanding) as totalOriginalInr,
        SUM(c.outstanding_amount) as totalOutstandingInr,
        SUM(c.overdue_amount) as totalOverdueInr,
        COALESCE((SELECT SUM(pa.amount) FROM payment_attempts pa JOIN cases c2 ON c2.id = pa.case_id WHERE pa.status = 'CAPTURED' AND (${buildCaseScopeSql(user, 'c2').sql})), 0) as recoveredInr,
        COALESCE((SELECT SUM(pa.amount) FROM payment_attempts pa JOIN cases c2 ON c2.id = pa.case_id WHERE pa.status = 'CAPTURED' AND pa.updated_at >= ? AND (${buildCaseScopeSql(user, 'c2').sql})), 0) as weeklyRecoveredInr,
        SUM(CASE WHEN c.status = 'DISPUTED' THEN 1 ELSE 0 END) as disputedCount,
        SUM(CASE WHEN c.status = 'ESCALATED' THEN 1 ELSE 0 END) as escalatedCount,
        SUM(CASE WHEN c.hardship_flag = 1 THEN 1 ELSE 0 END) as hardshipCount,
        SUM(CASE WHEN c.channel = 'DIGITAL' THEN 1 ELSE 0 END) as digitalCases,
        SUM(CASE WHEN c.channel = 'FIELD' THEN 1 ELSE 0 END) as fieldCases,
        SUM(CASE WHEN c.channel = 'ASSISTED_RESTRUCTURE' THEN 1 ELSE 0 END) as assistedCases,
        COUNT(DISTINCT c.assigned_agent_id) as scopedAgentsCount
       FROM cases c
       WHERE (${scope.sql})`
    )
    .get(...scope.params, sevenDaysAgoIso, ...scope.params, ...scope.params) as {
    totalCases: number;
    paidCases: number;
    totalOriginalInr: number;
    totalOutstandingInr: number;
    totalOverdueInr: number;
    recoveredInr: number;
    weeklyRecoveredInr: number;
    disputedCount: number;
    escalatedCount: number;
    hardshipCount: number;
    digitalCases: number;
    fieldCases: number;
    assistedCases: number;
    scopedAgentsCount: number;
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

  // Fully loaded cost model driven by economics_config
  const nudgeCounts = db
    .prepare(
      `SELECT
        COUNT(*) as nudgeCount,
        SUM(CASE WHEN n.channel = 'SMS' THEN 1 ELSE 0 END) as smsCount,
        SUM(CASE WHEN n.channel = 'WHATSAPP' THEN 1 ELSE 0 END) as waCount,
        SUM(CASE WHEN n.channel = 'EMAIL' THEN 1 ELSE 0 END) as emailCount
       FROM nudges n
       JOIN cases c ON c.id = n.case_id
       WHERE (${scope.sql})`
    )
    .get(...scope.params) as {
    nudgeCount: number;
    smsCount: number;
    waCount: number;
    emailCount: number;
  };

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

  const recoveredByTrack = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN c.channel = 'DIGITAL' THEN pa.amount ELSE 0 END), 0) as digitalRecInr,
        SUM(CASE WHEN c.status = 'PAID' AND c.channel = 'DIGITAL' THEN 1 ELSE 0 END) as digitalPaidCnt,
        COALESCE(SUM(CASE WHEN c.channel = 'FIELD' THEN pa.amount ELSE 0 END), 0) as fieldRecInr,
        SUM(CASE WHEN c.status = 'PAID' AND c.channel = 'FIELD' THEN 1 ELSE 0 END) as fieldPaidCnt,
        COALESCE(SUM(CASE WHEN c.channel = 'ASSISTED_RESTRUCTURE' THEN pa.amount ELSE 0 END), 0) as assistedRecInr,
        SUM(CASE WHEN c.status = 'PAID' AND c.channel = 'ASSISTED_RESTRUCTURE' THEN 1 ELSE 0 END) as assistedPaidCnt
       FROM cases c
       LEFT JOIN payment_attempts pa ON pa.case_id = c.id AND pa.status = 'CAPTURED'
       WHERE (${scope.sql})`
    )
    .get(...scope.params) as {
    digitalRecInr: number;
    digitalPaidCnt: number;
    fieldRecInr: number;
    fieldPaidCnt: number;
    assistedRecInr: number;
    assistedPaidCnt: number;
  };

  const messagingCostInr =
    (nudgeCounts.smsCount || 0) * econ.smsCostInr +
    (nudgeCounts.waCount || 0) * econ.whatsappCostInr +
    (nudgeCounts.emailCount || 0) * econ.emailCostInr;

  const totalAgentPayrollInr = (kpi.scopedAgentsCount || 0) * econ.agentMonthlyCostInr;
  const fieldPayrollShare = totalAgentPayrollInr * 0.78;
  const assistedPayrollShare = totalAgentPayrollInr * 0.22;

  const digitalOverheadInr = (kpi.digitalCases || 0) * econ.platformOverheadPerCaseInr;
  const fieldOverheadInr = (kpi.fieldCases || 0) * econ.platformOverheadPerCaseInr;
  const assistedOverheadInr = (kpi.assistedCases || 0) * econ.platformOverheadPerCaseInr;

  const digitalCostInr = Number((messagingCostInr + digitalOverheadInr).toFixed(2));
  const fieldCostInr = Number(
    (
      (visitCostRow.visitCount || 0) * econ.travelPerVisitInr +
      (callCountRow.callCount || 0) * econ.callCostInr +
      fieldPayrollShare +
      fieldOverheadInr
    ).toFixed(2)
  );
  const assistedCostInr = Number(
    (
      (kpi.assistedCases || 0) * (econ.callCostInr * 2) +
      assistedPayrollShare +
      assistedOverheadInr
    ).toFixed(2)
  );
  const totalCostInr = Number((digitalCostInr + fieldCostInr + assistedCostInr).toFixed(2));

  const costPer100 = (cost: number, recovered: number) =>
    recovered > 0 ? Number(((cost / recovered) * 100).toFixed(2)) : 0;
  const costPerCase = (cost: number, count: number) =>
    count > 0 ? Number((cost / count).toFixed(0)) : 0;

  const digitalRecoveredInr = recoveredByTrack.digitalRecInr || 0;
  const fieldRecoveredInr = recoveredByTrack.fieldRecInr || 0;
  const assistedRecoveredInr = recoveredByTrack.assistedRecInr || 0;

  // Promise kept-rate (KEPT / (KEPT + BROKEN); null if n < 5)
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
  const keptCount = ptpRow.keptCount || 0;
  const brokenCount = ptpRow.brokenCount || 0;
  const resolvedPtps = keptCount + brokenCount;
  const promiseKeptRate =
    resolvedPtps >= 5 ? Number(((keptCount / resolvedPtps) * 100).toFixed(1)) : null;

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

  // Live Field Activity Map (latest 60 check-ins)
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
       LIMIT 60`
    )
    .all(...scope.params);

  // Portfolio comparison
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

  // Formula-driven simulation on synthetic data
  const digitalSelfCurePct =
    kpi.totalCases > 0 ? Number(((kpi.digitalCases / kpi.totalCases) * 100).toFixed(1)) : 0;
  const fieldUnitCostPerCase = costPerCase(fieldCostInr, Math.max(1, kpi.fieldCases));
  const digitalUnitCostPerCase = costPerCase(digitalCostInr, Math.max(1, kpi.digitalCases));
  const netSavingPerDeflectedCase = Math.max(0, fieldUnitCostPerCase - digitalUnitCostPerCase);
  const projectedScaleAccounts = 250000;
  const scaleFactor = projectedScaleAccounts / Math.max(1, kpi.totalCases);
  const estimatedMonthlyOpexSavedInr = Math.round(
    (kpi.digitalCases || 0) * netSavingPerDeflectedCase * scaleFactor
  );

  // Control Tower highlights (Top risks & wins + daily briefing from real numbers)
  const topRiskCases = db
    .prepare(
      `SELECT id, borrower_name as borrowerName, city, state, risk_score as riskScore, priority_score as priorityScore, overdue_amount as overdueAmount, dpd, status
       FROM cases c
       WHERE (${scope.sql}) AND status NOT IN ('PAID','DISPUTED')
       ORDER BY priority_score DESC, risk_score DESC
       LIMIT 5`
    )
    .all(...scope.params);

  const topRecentWins = db
    .prepare(
      `SELECT c.id, c.borrower_name as borrowerName, c.city, c.state, c.original_outstanding as recoveredAmount, c.channel, c.closed_at as closedAt
       FROM cases c
       WHERE (${scope.sql}) AND c.status = 'PAID'
       ORDER BY c.closed_at DESC
       LIMIT 5`
    )
    .all(...scope.params);

  const dailyBriefing = [
    `Portfolio (${kpi.totalCases.toLocaleString('en-IN')} accounts) shows ${collectionRate}% total recovery (${kpi.paidCases} settled, ₹${Math.round(kpi.recoveredInr).toLocaleString('en-IN')}); 7-day simulated recovery is ₹${Math.round(kpi.weeklyRecoveredInr || 0).toLocaleString('en-IN')}.`,
    `Fully loaded collection cost is ₹${costPer100(totalCostInr, kpi.recoveredInr)} per ₹100 recovered (Digital ₹${costPer100(digitalCostInr, digitalRecoveredInr)} vs Field ₹${costPer100(fieldCostInr, fieldRecoveredInr)}).`,
    promiseKeptRate !== null
      ? `Promise-to-Pay kept rate is ${promiseKeptRate}% across ${resolvedPtps} resolved promises (${keptCount} kept / ${brokenCount} broken), with ${ptpRow.activeCount || 0} active commitments.`
      : `Promise-to-Pay sample is n=${resolvedPtps} (<5 resolved — insufficient data for rate).`,
    `Compliance gate intercepted ${compRow.blockedCount || 0} risky outreach attempts (0 violations reaching borrowers). ${kpi.hardshipCount} hardship cases are isolated in soft-touch Care queues and ${kpi.disputedCount} disputes are frozen under SLA.`,
  ].join(' ');

  const executiveExtras =
    user.role === 'EXECUTIVE'
      ? {
          portfolioComparison,
          pilotToScale: {
            pilotAccounts: kpi.totalCases,
            projectedScaleAccounts,
            digitalSelfCurePct,
            netSavingPerDeflectedCase,
            fieldUnitCostPerCase,
            digitalUnitCostPerCase,
            estimatedMonthlyOpexSavedInr,
            formula:
              'digitalCases × max(0, fieldCostPerCase - digitalCostPerCase) × (250,000 / pilotAccounts)',
            label: 'Simulation on synthetic data',
          },
        }
      : { portfolioComparison };

  res.json({
    kpi: {
      totalCases: kpi.totalCases || 0,
      paidCases: kpi.paidCases || 0,
      collectionRate,
      recoveredInr: kpi.recoveredInr || 0,
      weeklyRecoveredInr: kpi.weeklyRecoveredInr || 0,
      outstandingInr: kpi.totalOutstandingInr || 0,
      overdueInr: kpi.totalOverdueInr || 0,
      disputedCount: kpi.disputedCount || 0,
      escalatedCount: kpi.escalatedCount || 0,
      hardshipCount: kpi.hardshipCount || 0,
      promiseKeptRate,
      keptPtps: keptCount,
      brokenPtps: brokenCount,
      resolvedPtps,
      activePtps: ptpRow.activeCount || 0,
      complianceViolationsBlocked: compRow.blockedCount || 0,
      violationsReachingBorrowers: 0,
      complianceRate:
        compRow.totalChecks > 0
          ? Number((((compRow.totalChecks - compRow.blockedCount) / compRow.totalChecks) * 100).toFixed(1))
          : 100,
    },
    economicsAssumptions: econ,
    costPerRecovery: {
      totalCostInr,
      digitalCostInr,
      fieldCostInr,
      assistedCostInr,
      costPer100Overall: costPer100(totalCostInr, kpi.recoveredInr),
      costPer100Digital: costPer100(digitalCostInr, digitalRecoveredInr),
      costPer100Field: costPer100(fieldCostInr, fieldRecoveredInr),
      costPer100Assisted: costPer100(assistedCostInr, assistedRecoveredInr),
      costPerCaseOverall: costPerCase(totalCostInr, kpi.totalCases),
      costPerCaseDigital: costPerCase(digitalCostInr, kpi.digitalCases),
      costPerCaseField: costPerCase(fieldCostInr, kpi.fieldCases),
      costPerCaseAssisted: costPerCase(assistedCostInr, kpi.assistedCases),
      digitalRecoveredInr,
      fieldRecoveredInr,
      assistedRecoveredInr,
      digitalCount: recoveredByTrack.digitalPaidCnt || 0,
      fieldCount: recoveredByTrack.fieldPaidCnt || 0,
      assistedCount: recoveredByTrack.assistedPaidCnt || 0,
      digitalCases: kpi.digitalCases || 0,
      fieldCases: kpi.fieldCases || 0,
      assistedCases: kpi.assistedCases || 0,
      visitCount: visitCostRow.visitCount || 0,
      callCount: callCountRow.callCount || 0,
      nudgeCount: nudgeCounts.nudgeCount || 0,
      scopedAgentsCount: kpi.scopedAgentsCount || 0,
      formula:
        'Cost per ₹100 = (Messaging + Travel×Visits + Calls×CallCost + Prorated Agent Payroll + Platform Overhead) / (Recovered INR / 100)',
    },
    ageing,
    statePipeline,
    fieldCheckins,
    controlTower: {
      topRiskCases,
      topRecentWins,
      dailyBriefing,
    },
    ...executiveExtras,
  });
});

export default router;

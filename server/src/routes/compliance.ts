import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { getConfigValue } from '../db/migrations.js';
import { authenticate, buildCaseScopeSql, type AuthedRequest } from '../middleware/auth.js';
import type { ComplianceConfig } from '../types/index.js';

const router = Router();

router.get('/overview', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const scope = buildCaseScopeSql(req.user!, 'c');
  const cfg = getConfigValue<ComplianceConfig>(db, 'compliance_config');

  const totals = db
    .prepare(
      `SELECT
        COUNT(*) as totalChecks,
        SUM(CASE WHEN cl.decision = 'ALLOWED' THEN 1 ELSE 0 END) as allowedCount,
        SUM(CASE WHEN cl.decision = 'BLOCKED' THEN 1 ELSE 0 END) as blockedCount
       FROM compliance_logs cl
       JOIN cases c ON c.id = cl.case_id
       WHERE (${scope.sql})`
    )
    .get(...scope.params) as {
    totalChecks: number;
    allowedCount: number;
    blockedCount: number;
  };

  const byRule = db
    .prepare(
      `SELECT cl.rule_code as ruleCode, COUNT(*) as count
       FROM compliance_logs cl
       JOIN cases c ON c.id = cl.case_id
       WHERE (${scope.sql}) AND cl.decision = 'BLOCKED'
       GROUP BY cl.rule_code
       ORDER BY count DESC`
    )
    .all(...scope.params);

  const recentLogs = db
    .prepare(
      `SELECT cl.*, c.borrower_name, c.city, u.name as agent_name
       FROM compliance_logs cl
       JOIN cases c ON c.id = cl.case_id
       LEFT JOIN users u ON u.id = cl.agent_id
       WHERE (${scope.sql})
       ORDER BY cl.created_at DESC
       LIMIT 40`
    )
    .all(...scope.params);

  const user = req.user!;
  let agentFilterSql = "u.role = 'AGENT' AND u.active = 1";
  const agentParams: unknown[] = [];
  if (user.role === 'AGENT') {
    agentFilterSql += ' AND u.id = ?';
    agentParams.push(user.id);
  } else if (user.role === 'L2_MANAGER') {
    agentFilterSql += ' AND u.manager_id = ?';
    agentParams.push(user.id);
  } else if (user.role === 'L1_MANAGER') {
    const states = user.regionStates.length > 0 ? user.regionStates : user.state ? [user.state] : [];
    if (states.length > 0) {
      agentFilterSql += ` AND u.state IN (${states.map(() => '?').join(',')})`;
      agentParams.push(...states);
    } else {
      agentFilterSql += ' AND 1=0';
    }
  }

  const agentScores = db
    .prepare(
      `SELECT
        u.id as agentId, u.name, u.city, u.state,
        COUNT(cl.id) as totalChecks,
        SUM(CASE WHEN cl.decision = 'ALLOWED' THEN 1 ELSE 0 END) as allowedCount,
        SUM(CASE WHEN cl.decision = 'BLOCKED' THEN 1 ELSE 0 END) as blockedCount
       FROM users u
       LEFT JOIN compliance_logs cl ON cl.agent_id = u.id
       WHERE ${agentFilterSql}
       GROUP BY u.id
       ORDER BY blockedCount DESC, totalChecks DESC
       LIMIT 40`
    )
    .all(...agentParams) as Array<{
    agentId: string;
    name: string;
    city: string;
    state: string;
    totalChecks: number;
    allowedCount: number;
    blockedCount: number;
  }>;

  const formattedAgentScores = agentScores.map((a) => ({
    ...a,
    complianceScore:
      a.totalChecks > 0 ? Number(((a.allowedCount / a.totalChecks) * 100).toFixed(1)) : 100,
  }));

  res.json({
    config: cfg,
    totals: {
      totalChecks: totals.totalChecks || 0,
      allowedCount: totals.allowedCount || 0,
      blockedCount: totals.blockedCount || 0,
      complianceRate:
        totals.totalChecks > 0
          ? Number((((totals.allowedCount || 0) / totals.totalChecks) * 100).toFixed(1))
          : 100,
    },
    rulesCatalog: [
      {
        code: 'RBI_QUIET_HOURS',
        title: 'RBI Contact Window',
        description: `Outreach permitted only between ${String(cfg.quietHoursStart).padStart(
          2,
          '0'
        )}:00 and ${String(cfg.quietHoursEnd).padStart(2, '0')}:00 IST`,
        active: true,
      },
      {
        code: 'FREQ_CAP_WEEKLY',
        title: 'Weekly Contact Frequency Cap',
        description: `Max ${cfg.weeklyFrequencyCap} nudges / 7 days (${cfg.restructureWeeklyCap}/week for Hardship/Restructure)`,
        active: true,
      },
      {
        code: 'CONSENT_REQUIRED',
        title: 'Channel Opt-In Verification',
        description: 'Verifies SMS / WhatsApp / Email / Call consent before outreach',
        active: cfg.enforceConsent,
      },
      {
        code: 'DISPUTE_HOLD',
        title: 'Active Dispute Freeze',
        description: 'Blocks all outbound collection calls, visits, and nudges while DISPUTED',
        active: cfg.enforceDisputeHold,
      },
      {
        code: 'HARDSHIP_SOFT_TOUCH',
        title: 'Hardship Soft-Touch Policy',
        description: 'Prevents firm/escalation templates on hardship-flagged borrowers',
        active: cfg.blockHarshOnHardship,
      },
    ],
    byRule,
    recentLogs,
    agentScores: formattedAgentScores,
  });
});

export default router;

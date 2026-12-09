import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { DEFAULT_CONFIG, getConfigValue, setConfigValue } from '../db/migrations.js';
import { authenticate, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { logAudit } from '../services/auditService.js';
import { runRetentionAnonymizationJob } from '../services/retentionService.js';
import {
  computeNextBestAction,
  computeOverdueAmount,
  computePriorityScore,
  computeRiskScore,
  decideChannel,
  evaluateDefaultRule,
} from '../services/scoringService.js';
import { broadcastEvent } from '../services/sseService.js';
import type {
  CaseRow,
  ChannelConfig,
  ComplianceConfig,
  DefaultRuleConfig,
  EconomicsConfig,
  EscalationConfig,
  RetentionConfig,
  ScoringWeightsConfig,
} from '../types/index.js';

const router = Router();

router.get('/', authenticate, (_req, res) => {
  const db = getDb();
  res.json({
    default_rule: getConfigValue<DefaultRuleConfig>(db, 'default_rule') || DEFAULT_CONFIG.default_rule,
    scoring_weights: getConfigValue<ScoringWeightsConfig>(db, 'scoring_weights') || DEFAULT_CONFIG.scoring_weights,
    channel_config: getConfigValue<ChannelConfig>(db, 'channel_config') || DEFAULT_CONFIG.channel_config,
    compliance_config: getConfigValue<ComplianceConfig>(db, 'compliance_config') || DEFAULT_CONFIG.compliance_config,
    escalation_config: getConfigValue<EscalationConfig>(db, 'escalation_config') || DEFAULT_CONFIG.escalation_config,
    economics_config: getConfigValue<EconomicsConfig>(db, 'economics_config') || DEFAULT_CONFIG.economics_config,
    retention_config: getConfigValue<RetentionConfig>(db, 'retention_config') || DEFAULT_CONFIG.retention_config,
  });
});

const defaultRuleSchema = z.object({
  minMissedEmis: z.coerce.number().int().min(1).max(12),
  minDpd: z.coerce.number().int().min(1).max(180),
  operator: z.enum(['OR', 'AND']),
});

router.put(
  '/default-rule',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const parsed = defaultRuleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const db = getDb();
    const before = getConfigValue<DefaultRuleConfig>(db, 'default_rule');
    const next = parsed.data;
    setConfigValue(db, 'default_rule', next, req.user!.id);

    // Apply live to all cases
    const cases = db
      .prepare('SELECT id, missed_emi_count, dpd FROM cases')
      .all() as Array<{ id: string; missed_emi_count: number; dpd: number }>;

    const updateStmt = db.prepare('UPDATE cases SET is_default = ?, updated_at = ? WHERE id = ?');
    const nowIso = new Date().toISOString();
    let defaultCount = 0;

    const tx = db.transaction(() => {
      for (const c of cases) {
        const isDef = evaluateDefaultRule(c.missed_emi_count, c.dpd, next) ? 1 : 0;
        if (isDef) defaultCount++;
        updateStmt.run(isDef, nowIso, c.id);
      }
    });
    tx();

    logAudit(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'DEFAULT_RULE_UPDATED',
      entityType: 'system_config',
      entityId: 'default_rule',
      before,
      after: { ...next, liveDefaultCases: defaultCount },
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });

    broadcastEvent('config_updated', { key: 'default_rule', defaultCount });
    res.json({
      default_rule: next,
      liveStats: { totalCases: cases.length, defaultCases: defaultCount },
    });
  }
);

const channelSchema = z.object({
  fieldRiskThreshold: z.coerce.number().int().min(10).max(95),
  fieldDpdThreshold: z.coerce.number().int().min(1).max(180),
  softTouchOnHardship: z.boolean(),
});

router.put(
  '/channel-config',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const parsed = channelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const db = getDb();
    const before = getConfigValue<ChannelConfig>(db, 'channel_config');
    const next = parsed.data;
    setConfigValue(db, 'channel_config', next, req.user!.id);

    const cases = db
      .prepare('SELECT id, risk_score, dpd, hardship_flag FROM cases WHERE status != \'PAID\'')
      .all() as Array<{ id: string; risk_score: number; dpd: number; hardship_flag: number }>;
    const upd = db.prepare(
      'UPDATE cases SET channel = ?, channel_reason = ?, updated_at = ? WHERE id = ?'
    );
    const nowIso = new Date().toISOString();
    const counts = { FIELD: 0, DIGITAL: 0, ASSISTED_RESTRUCTURE: 0 };

    const tx = db.transaction(() => {
      for (const c of cases) {
        const dec = decideChannel(c.risk_score, c.dpd, c.hardship_flag === 1, next);
        counts[dec.channel]++;
        upd.run(dec.channel, dec.reason, nowIso, c.id);
      }
    });
    tx();

    logAudit(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'CHANNEL_CONFIG_UPDATED',
      entityType: 'system_config',
      entityId: 'channel_config',
      before,
      after: { ...next, counts },
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });

    res.json({ channel_config: next, liveCounts: counts });
  }
);

const complianceSchema = z.object({
  quietHoursStart: z.coerce.number().int().min(0).max(23),
  quietHoursEnd: z.coerce.number().int().min(1).max(23),
  weeklyFrequencyCap: z.coerce.number().int().min(1).max(14),
  restructureWeeklyCap: z.coerce.number().int().min(1).max(7),
  enforceConsent: z.boolean(),
  enforceDisputeHold: z.boolean(),
  blockHarshOnHardship: z.boolean(),
});

router.put(
  '/compliance-config',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const parsed = complianceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const db = getDb();
    const before = getConfigValue<ComplianceConfig>(db, 'compliance_config');
    setConfigValue(db, 'compliance_config', parsed.data, req.user!.id);

    logAudit(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'COMPLIANCE_CONFIG_UPDATED',
      entityType: 'system_config',
      entityId: 'compliance_config',
      before,
      after: parsed.data,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });

    res.json({ compliance_config: parsed.data });
  }
);

const escalationSchema = z.object({
  brokenPtpThreshold: z.coerce.number().int().min(1).max(10),
  disputeSlaHours: z.coerce.number().int().min(4).max(168),
  promiseGraceDays: z.coerce.number().int().min(0).max(7).default(2),
});

router.put(
  '/escalation-config',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const parsed = escalationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const db = getDb();
    const before = getConfigValue<EscalationConfig>(db, 'escalation_config');
    setConfigValue(db, 'escalation_config', parsed.data, req.user!.id);
    logAudit(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ESCALATION_CONFIG_UPDATED',
      entityType: 'system_config',
      entityId: 'escalation_config',
      before,
      after: parsed.data,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });
    res.json({ escalation_config: parsed.data });
  }
);

const economicsSchema = z.object({
  agentMonthlyCostInr: z.coerce.number().min(5000).max(200000),
  travelPerVisitInr: z.coerce.number().min(0).max(2000),
  callCostInr: z.coerce.number().min(0).max(200),
  smsCostInr: z.coerce.number().min(0).max(20),
  whatsappCostInr: z.coerce.number().min(0).max(20),
  emailCostInr: z.coerce.number().min(0).max(20),
  platformOverheadPerCaseInr: z.coerce.number().min(0).max(500),
});

router.put(
  '/economics-config',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const parsed = economicsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const db = getDb();
    const before = getConfigValue<EconomicsConfig>(db, 'economics_config');
    setConfigValue(db, 'economics_config', parsed.data, req.user!.id);
    logAudit(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ECONOMICS_CONFIG_UPDATED',
      entityType: 'system_config',
      entityId: 'economics_config',
      before,
      after: parsed.data,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });
    res.json({ economics_config: parsed.data });
  }
);

const retentionSchema = z.object({
  retentionMonths: z.coerce.number().int().min(1).max(120),
});

router.put(
  '/retention-config',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const parsed = retentionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const db = getDb();
    const before = getConfigValue<RetentionConfig>(db, 'retention_config');
    setConfigValue(db, 'retention_config', parsed.data, req.user!.id);
    logAudit(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'RETENTION_CONFIG_UPDATED',
      entityType: 'system_config',
      entityId: 'retention_config',
      before,
      after: parsed.data,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });
    res.json({ retention_config: parsed.data });
  }
);

router.get(
  '/retention/logs',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (_req, res) => {
    const db = getDb();
    const logs = db
      .prepare('SELECT * FROM retention_job_logs ORDER BY created_at DESC LIMIT 20')
      .all();
    res.json({ logs });
  }
);

router.post(
  '/retention/run',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const result = runRetentionAnonymizationJob(db, req.user!.id, req.user!.role, {
      demoForceClosed: Boolean(req.body?.demoForceClosed),
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });
    res.json(result);
  }
);

export function recalculateCaseScoreAndChannel(caseId: string): void {
  const db = getDb();
  const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId) as CaseRow | undefined;
  if (!row) return;

  const weights = getConfigValue<ScoringWeightsConfig>(db, 'scoring_weights');
  const channelCfg = getConfigValue<ChannelConfig>(db, 'channel_config');
  const scoring = computeRiskScore(
    {
      dpd: row.dpd,
      missedEmiCount: row.missed_emi_count,
      brokenPtpCount: row.broken_ptp_count,
      noContactCount: row.no_contact_count,
      latestSentiment: row.latest_sentiment,
      hardshipFlag: row.hardship_flag === 1,
      loanType: row.loan_type,
      outstandingAmount: row.outstanding_amount,
      emiAmount: row.emi_amount,
      paymentHistory: JSON.parse(row.payment_history_json || '[]'),
    },
    weights
  );
  const channelDecision = decideChannel(
    scoring.score,
    row.dpd,
    row.hardship_flag === 1,
    channelCfg
  );
  const overdueAmount = computeOverdueAmount(
    row.emi_amount,
    row.missed_emi_count,
    row.outstanding_amount
  );
  const hasAnyConsent =
    row.sms_consent === 1 ||
    row.whatsapp_consent === 1 ||
    row.email_consent === 1 ||
    row.call_consent === 1;
  const priority = computePriorityScore({
    riskScore: scoring.score,
    status: row.status,
    overdueAmount,
    outstandingAmount: row.outstanding_amount,
    noContactCount: row.no_contact_count,
    hardshipFlag: row.hardship_flag === 1,
    hasAnyConsent,
  });
  const nba = computeNextBestAction({
    status: row.status,
    channel: channelDecision.channel,
    riskScore: scoring.score,
    priorityScore: priority.priorityScore,
    dpd: row.dpd,
    overdueAmount,
    hardshipFlag: row.hardship_flag === 1,
    brokenPtpCount: row.broken_ptp_count,
    noContactCount: row.no_contact_count,
    latestSentiment: row.latest_sentiment,
    language: row.language,
  });
  db.prepare(
    `UPDATE cases
     SET risk_score = ?, risk_reasons_json = ?, priority_score = ?, overdue_amount = ?, statistical_prob = ?, next_best_action_json = ?, channel = ?, channel_reason = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    scoring.score,
    JSON.stringify(scoring.reasons),
    priority.priorityScore,
    overdueAmount,
    scoring.statisticalProb,
    JSON.stringify(nba),
    channelDecision.channel,
    channelDecision.reason,
    new Date().toISOString(),
    caseId
  );
}

export default router;

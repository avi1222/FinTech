import type Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import { getConfigValue, setConfigValue } from '../db/migrations.js';
import type { CaseRow, ChannelConfig, ScoringWeightsConfig } from '../types/index.js';
import { logAudit } from './auditService.js';
import {
  computeNextBestAction,
  computeOverdueAmount,
  computePriorityScore,
  computeRiskScore,
  decideChannel,
} from './scoringService.js';

export interface ModelProposalRecord {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  beforeWeights: ScoringWeightsConfig;
  afterWeights: ScoringWeightsConfig;
  explanation: Array<{
    parameter: string;
    before: number;
    after: number;
    evidence: string;
    metrics?: Record<string, number | string | null>;
  }>;
  impactSummary: {
    casesAnalyzed: number;
    avgScoreDelta: number;
    channelShiftsToField: number;
    channelShiftsToDigital: number;
    ptpKeptRatePct: number | null;
    ptpSampleSize: number;
    nbaOverrideCount: number;
  };
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export function generateLearningProposal(db: Database.Database): ModelProposalRecord {
  const beforeWeights = getConfigValue<ScoringWeightsConfig>(db, 'scoring_weights');
  const channelCfg = getConfigValue<ChannelConfig>(db, 'channel_config');

  // Query real DB outcomes at proposal time (no hardcoded figures)
  const stats = db
    .prepare(
      `SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'PAID' THEN 1 ELSE 0 END) as paidCount,
        SUM(CASE WHEN broken_ptp_count > 0 THEN 1 ELSE 0 END) as brokenCohortTotal,
        SUM(CASE WHEN broken_ptp_count > 0 AND status != 'PAID' THEN 1 ELSE 0 END) as brokenUnpaidCount,
        SUM(CASE WHEN no_contact_count >= 2 THEN 1 ELSE 0 END) as noContactCohortTotal,
        SUM(CASE WHEN no_contact_count >= 2 AND status != 'PAID' THEN 1 ELSE 0 END) as noContactUnpaidCount,
        SUM(CASE WHEN hardship_flag = 1 THEN 1 ELSE 0 END) as hardshipTotal,
        SUM(CASE WHEN hardship_flag = 1 AND (status = 'PAID' OR status = 'RESTRUCTURE' OR channel = 'ASSISTED_RESTRUCTURE') THEN 1 ELSE 0 END) as hardshipEngagedCount,
        SUM(CASE WHEN hardship_flag = 1 AND status = 'PAID' THEN 1 ELSE 0 END) as hardshipPaidCount
       FROM cases`
    )
    .get() as {
    total: number;
    paidCount: number;
    brokenCohortTotal: number;
    brokenUnpaidCount: number;
    noContactCohortTotal: number;
    noContactUnpaidCount: number;
    hardshipTotal: number;
    hardshipEngagedCount: number;
    hardshipPaidCount: number;
  };

  const ptpStats = db
    .prepare(
      `SELECT
        SUM(CASE WHEN status = 'KEPT' THEN 1 ELSE 0 END) as keptCount,
        SUM(CASE WHEN status = 'BROKEN' THEN 1 ELSE 0 END) as brokenCount
       FROM promises`
    )
    .get() as { keptCount: number | null; brokenCount: number | null };

  const nbaStats = db
    .prepare(
      `SELECT
        COUNT(*) as totalDecisions,
        SUM(CASE WHEN decision = 'OVERRIDDEN' THEN 1 ELSE 0 END) as overrideCount
       FROM nba_overrides`
    )
    .get() as { totalDecisions: number; overrideCount: number | null };

  const keptCount = ptpStats.keptCount || 0;
  const brokenCount = ptpStats.brokenCount || 0;
  const ptpSampleSize = keptCount + brokenCount;
  const ptpKeptRatePct =
    ptpSampleSize >= 5 ? Number(((keptCount / ptpSampleSize) * 100).toFixed(1)) : null;

  const brokenPersistencePct =
    stats.brokenCohortTotal > 0
      ? Number(((stats.brokenUnpaidCount / stats.brokenCohortTotal) * 100).toFixed(1))
      : 0;
  const noContactDefaultPct =
    stats.noContactCohortTotal > 0
      ? Number(((stats.noContactUnpaidCount / stats.noContactCohortTotal) * 100).toFixed(1))
      : 0;
  const paidRatePct =
    stats.total > 0 ? Number(((stats.paidCount / stats.total) * 100).toFixed(1)) : 0;
  const hardshipPaidPct =
    stats.hardshipTotal > 0
      ? Number(((stats.hardshipPaidCount / stats.hardshipTotal) * 100).toFixed(1))
      : 0;

  const afterWeights: ScoringWeightsConfig = {
    ...beforeWeights,
    brokenPtpWeight: Number(
      Math.min(13, beforeWeights.brokenPtpWeight + (brokenPersistencePct >= 65 ? 1.2 : 0.5)).toFixed(1)
    ),
    noContactWeight: Number(
      Math.min(7, beforeWeights.noContactWeight + (noContactDefaultPct >= 70 ? 0.8 : 0.4)).toFixed(1)
    ),
    recentPaymentBonus: Number(
      Math.max(-14, beforeWeights.recentPaymentBonus - (paidRatePct >= 10 ? 1.0 : 0.5)).toFixed(1)
    ),
    hardshipWeight: Number(
      Math.max(2.5, beforeWeights.hardshipWeight - (hardshipPaidPct >= 5 ? 0.8 : 0.4)).toFixed(1)
    ),
  };

  const ptpEvidence =
    ptpKeptRatePct !== null
      ? `Portfolio Promise-Kept rate is ${ptpKeptRatePct}% (${keptCount} kept / ${ptpSampleSize} resolved).`
      : `Promise sample n=${ptpSampleSize} (<5 resolved; insufficient data for rate).`;

  const explanation: ModelProposalRecord['explanation'] = [
    {
      parameter: 'brokenPtpWeight',
      before: beforeWeights.brokenPtpWeight,
      after: afterWeights.brokenPtpWeight,
      evidence: `Queried ${stats.brokenUnpaidCount}/${stats.brokenCohortTotal} (${brokenPersistencePct}%) cases with >=1 broken promise remain unpaid. ${ptpEvidence}`,
      metrics: {
        brokenUnpaidCount: stats.brokenUnpaidCount,
        brokenCohortTotal: stats.brokenCohortTotal,
        brokenPersistencePct,
        ptpKeptRatePct,
        ptpSampleSize,
      },
    },
    {
      parameter: 'noContactWeight',
      before: beforeWeights.noContactWeight,
      after: afterWeights.noContactWeight,
      evidence: `Queried ${stats.noContactUnpaidCount}/${stats.noContactCohortTotal} (${noContactDefaultPct}%) cases with 2+ unreachable attempts remain unpaid; raising priority for field address verification.`,
      metrics: {
        noContactUnpaidCount: stats.noContactUnpaidCount,
        noContactCohortTotal: stats.noContactCohortTotal,
        noContactDefaultPct,
      },
    },
    {
      parameter: 'recentPaymentBonus',
      before: beforeWeights.recentPaymentBonus,
      after: afterWeights.recentPaymentBonus,
      evidence: `Queried ${stats.paidCount}/${stats.total} (${paidRatePct}%) settled cases; strengthening prior-cycle payment credit keeps self-cure borrowers on low-cost Digital outreach.`,
      metrics: {
        paidCount: stats.paidCount,
        totalCases: stats.total,
        paidRatePct,
      },
    },
    {
      parameter: 'hardshipWeight',
      before: beforeWeights.hardshipWeight,
      after: afterWeights.hardshipWeight,
      evidence: `Queried ${stats.hardshipTotal} hardship-flagged cases (${stats.hardshipPaidCount} settled, ${hardshipPaidPct}% cure rate; ${nbaStats.overrideCount || 0} manager NBA overrides logged); moderating penalty while keeping Care Queue soft-touch routing.`,
      metrics: {
        hardshipTotal: stats.hardshipTotal,
        hardshipPaidCount: stats.hardshipPaidCount,
        hardshipPaidPct,
        nbaOverrideCount: nbaStats.overrideCount || 0,
      },
    },
  ];

  // Simulate impact across sample of active cases
  const activeCases = db
    .prepare("SELECT * FROM cases WHERE status != 'PAID' LIMIT 500")
    .all() as CaseRow[];

  let deltaSum = 0;
  let shiftsToField = 0;
  let shiftsToDigital = 0;

  for (const c of activeCases) {
    const nextRes = computeRiskScore(
      {
        dpd: c.dpd,
        missedEmiCount: c.missed_emi_count,
        brokenPtpCount: c.broken_ptp_count,
        noContactCount: c.no_contact_count,
        latestSentiment: c.latest_sentiment,
        hardshipFlag: c.hardship_flag === 1,
        loanType: c.loan_type,
        outstandingAmount: c.outstanding_amount,
        emiAmount: c.emi_amount,
        paymentHistory: JSON.parse(c.payment_history_json || '[]'),
      },
      afterWeights
    );
    deltaSum += nextRes.score - c.risk_score;
    const nextCh = decideChannel(nextRes.score, c.dpd, c.hardship_flag === 1, channelCfg).channel;
    if (c.channel !== 'FIELD' && nextCh === 'FIELD') shiftsToField++;
    if (c.channel !== 'DIGITAL' && nextCh === 'DIGITAL') shiftsToDigital++;
  }

  const impactSummary = {
    casesAnalyzed: stats.total,
    avgScoreDelta: activeCases.length > 0 ? Number((deltaSum / activeCases.length).toFixed(2)) : 0,
    channelShiftsToField: shiftsToField,
    channelShiftsToDigital: shiftsToDigital,
    ptpKeptRatePct,
    ptpSampleSize,
    nbaOverrideCount: nbaStats.overrideCount || 0,
  };

  const id = uuidv4();
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO model_proposals (
      id, status, before_weights_json, after_weights_json, explanation_json, impact_summary_json, created_at
    ) VALUES (?, 'PENDING', ?, ?, ?, ?, ?)`
  ).run(
    id,
    JSON.stringify(beforeWeights),
    JSON.stringify(afterWeights),
    JSON.stringify(explanation),
    JSON.stringify(impactSummary),
    nowIso
  );

  return {
    id,
    status: 'PENDING',
    beforeWeights,
    afterWeights,
    explanation,
    impactSummary,
    reviewedBy: null,
    reviewNote: null,
    createdAt: nowIso,
    reviewedAt: null,
  };
}

export function applyApprovedProposal(
  db: Database.Database,
  proposalId: string,
  reviewerId: string,
  reviewerRole: string,
  reviewNote: string,
  ipAddress?: string,
  userAgent?: string
): { updatedCases: number } {
  const row = db
    .prepare("SELECT * FROM model_proposals WHERE id = ? AND status = 'PENDING'")
    .get(proposalId) as
    | {
        id: string;
        before_weights_json: string;
        after_weights_json: string;
      }
    | undefined;

  if (!row) {
    throw new Error('Pending model proposal not found');
  }

  const afterWeights = JSON.parse(row.after_weights_json) as ScoringWeightsConfig;
  const beforeWeights = JSON.parse(row.before_weights_json) as ScoringWeightsConfig;
  const channelCfg = getConfigValue<ChannelConfig>(db, 'channel_config');
  const nowIso = new Date().toISOString();

  setConfigValue(db, 'scoring_weights', afterWeights, reviewerId);

  const cases = db.prepare('SELECT * FROM cases').all() as CaseRow[];
  const upd = db.prepare(
    `UPDATE cases
     SET risk_score = ?, risk_reasons_json = ?, priority_score = ?, overdue_amount = ?, statistical_prob = ?, next_best_action_json = ?, channel = ?, channel_reason = ?, updated_at = ?
     WHERE id = ?`
  );

  const tx = db.transaction(() => {
    for (const c of cases) {
      const scoring = computeRiskScore(
        {
          dpd: c.dpd,
          missedEmiCount: c.missed_emi_count,
          brokenPtpCount: c.broken_ptp_count,
          noContactCount: c.no_contact_count,
          latestSentiment: c.latest_sentiment,
          hardshipFlag: c.hardship_flag === 1,
          loanType: c.loan_type,
          outstandingAmount: c.outstanding_amount,
          emiAmount: c.emi_amount,
          paymentHistory: JSON.parse(c.payment_history_json || '[]'),
        },
        afterWeights
      );
      const ch = decideChannel(scoring.score, c.dpd, c.hardship_flag === 1, channelCfg);
      const overdueAmount = computeOverdueAmount(c.emi_amount, c.missed_emi_count, c.outstanding_amount);
      const hasAnyConsent =
        c.sms_consent === 1 || c.whatsapp_consent === 1 || c.email_consent === 1 || c.call_consent === 1;
      const priority = computePriorityScore({
        riskScore: scoring.score,
        status: c.status,
        overdueAmount,
        outstandingAmount: c.outstanding_amount,
        noContactCount: c.no_contact_count,
        hardshipFlag: c.hardship_flag === 1,
        hasAnyConsent,
      });
      const nba = computeNextBestAction({
        status: c.status,
        channel: ch.channel,
        riskScore: scoring.score,
        priorityScore: priority.priorityScore,
        dpd: c.dpd,
        overdueAmount,
        hardshipFlag: c.hardship_flag === 1,
        brokenPtpCount: c.broken_ptp_count,
        noContactCount: c.no_contact_count,
        latestSentiment: c.latest_sentiment,
        language: c.language,
      });
      upd.run(
        scoring.score,
        JSON.stringify(scoring.reasons),
        priority.priorityScore,
        overdueAmount,
        scoring.statisticalProb,
        JSON.stringify(nba),
        ch.channel,
        ch.reason,
        nowIso,
        c.id
      );
    }

    db.prepare(
      `UPDATE model_proposals
       SET status = 'APPROVED', reviewed_by = ?, review_note = ?, reviewed_at = ?
       WHERE id = ?`
    ).run(reviewerId, reviewNote, nowIso, proposalId);
  });
  tx();

  logAudit(db, {
    actorId: reviewerId,
    actorRole: reviewerRole,
    action: 'MODEL_WEIGHTS_APPROVED',
    entityType: 'model_proposal',
    entityId: proposalId,
    before: beforeWeights,
    after: { afterWeights, reviewNote, reScoredCases: cases.length },
    ipAddress,
    userAgent,
  });

  return { updatedCases: cases.length };
}

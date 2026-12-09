import type Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import { getConfigValue, setConfigValue } from '../db/migrations.js';
import type { CaseRow, ChannelConfig, ScoringWeightsConfig } from '../types/index.js';
import { logAudit } from './auditService.js';
import { computeRiskScore, decideChannel } from './scoringService.js';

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
  }>;
  impactSummary: {
    casesAnalyzed: number;
    avgScoreDelta: number;
    channelShiftsToField: number;
    channelShiftsToDigital: number;
  };
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export function generateLearningProposal(db: Database.Database): ModelProposalRecord {
  const beforeWeights = getConfigValue<ScoringWeightsConfig>(db, 'scoring_weights');
  const channelCfg = getConfigValue<ChannelConfig>(db, 'channel_config');

  // Analyze real DB outcomes
  const stats = db
    .prepare(
      `SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'PAID' THEN 1 ELSE 0 END) as paidCount,
        AVG(CASE WHEN broken_ptp_count > 0 AND status != 'PAID' THEN 1.0 ELSE 0.0 END) as brokenPersistenceRate,
        AVG(CASE WHEN no_contact_count >= 2 AND status != 'PAID' THEN 1.0 ELSE 0.0 END) as noContactDefaultRate,
        AVG(CASE WHEN hardship_flag = 1 AND status = 'PAID' THEN 1.0 ELSE 0.0 END) as hardshipCureRate
       FROM cases`
    )
    .get() as {
    total: number;
    paidCount: number;
    brokenPersistenceRate: number;
    noContactDefaultRate: number;
    hardshipCureRate: number;
  };

  const afterWeights: ScoringWeightsConfig = {
    ...beforeWeights,
    brokenPtpWeight: Number(
      Math.min(14, beforeWeights.brokenPtpWeight + (stats.brokenPersistenceRate > 0.12 ? 1.5 : 0.5)).toFixed(1)
    ),
    noContactWeight: Number(
      Math.min(7, beforeWeights.noContactWeight + (stats.noContactDefaultRate > 0.1 ? 1.0 : 0.5)).toFixed(1)
    ),
    recentPaymentBonus: Number(
      Math.max(-14, beforeWeights.recentPaymentBonus - (stats.paidCount > 300 ? 1.0 : 0.5)).toFixed(1)
    ),
    hardshipWeight: Number(
      Math.max(3, beforeWeights.hardshipWeight - (stats.hardshipCureRate > 0.05 ? 1.0 : 0.5)).toFixed(1)
    ),
  };

  const explanation = [
    {
      parameter: 'brokenPtpWeight',
      before: beforeWeights.brokenPtpWeight,
      after: afterWeights.brokenPtpWeight,
      evidence: `Observed ${Math.round(
        stats.brokenPersistenceRate * 100
      )}% delinquency persistence when borrower has broken >=1 promise; increasing weight surfaces repeat-break accounts earlier.`,
    },
    {
      parameter: 'noContactWeight',
      before: beforeWeights.noContactWeight,
      after: afterWeights.noContactWeight,
      evidence: `${Math.round(
        stats.noContactDefaultRate * 100
      )}% of cases with 2+ unreachable attempts remain unpaid; raising priority for field address verification.`,
    },
    {
      parameter: 'recentPaymentBonus',
      before: beforeWeights.recentPaymentBonus,
      after: afterWeights.recentPaymentBonus,
      evidence: `Borrowers who paid in the prior cycle show strong self-cure propensity across ${stats.paidCount} settled cases; strengthening bonus keeps them on low-cost Digital track.`,
    },
    {
      parameter: 'hardshipWeight',
      before: beforeWeights.hardshipWeight,
      after: afterWeights.hardshipWeight,
      evidence: `Hardship-flagged cases respond better to soft-touch restructure offers than high-pressure escalation; moderating risk penalty.`,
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
     SET risk_score = ?, risk_reasons_json = ?, channel = ?, channel_reason = ?, updated_at = ?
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
      upd.run(scoring.score, JSON.stringify(scoring.reasons), ch.channel, ch.reason, nowIso, c.id);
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

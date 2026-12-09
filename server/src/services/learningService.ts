import type Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import { getConfigValue, setConfigValue } from '../db/migrations.js';
import { buildCaseScopeSql } from '../middleware/auth.js';
import type { AuthUser, CaseRow, ChannelConfig, ScoringWeightsConfig } from '../types/index.js';
import { logAudit } from './auditService.js';
import {
  computeNextBestAction,
  computeOverdueAmount,
  computePriorityScore,
  computeRiskScore,
  decideChannel,
} from './scoringService.js';

export interface SplitMetrics {
  sampleSize: number;
  positiveRatePct: number;
  auc: number;
  brierScore: number;
  precisionAtTop10Pct: number;
  precisionAtTop100: number;
  topDecileRecoveryCapturePct: number;
}

export interface BacktestComparison {
  trainSize: number;
  heldOutSize: number;
  splitCutoffDate: string;
  recommendation: 'PROPOSE_UPDATE' | 'NO_CHANGE_RECOMMENDED';
  recommendationReason: string;
  before: SplitMetrics;
  after: SplitMetrics;
}

export interface FairnessGroupMetric {
  group: string;
  count: number;
  avgRiskScore: number;
  fieldRoutingRatePct: number;
}

export interface ModelCardData {
  scopeLabel: string;
  featuresUsed: Array<{ name: string; description: string }>;
  explainabilityMethod: string;
  dataWindow: {
    from: string;
    to: string;
    totalCases: number;
    trainCases: number;
    heldOutCases: number;
  };
  limitations: string[];
  fairnessCheck: {
    thresholdPct: number;
    byState: FairnessGroupMetric[];
    byLanguage: FairnessGroupMetric[];
    maxStateFieldGapPct: number;
    maxLanguageFieldGapPct: number;
    maxStateRiskGap: number;
    maxLanguageRiskGap: number;
    status: 'PASS' | 'FLAGGED';
    summary: string;
  };
}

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
    backtest?: BacktestComparison;
  };
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

interface ParsedCaseSample {
  row: CaseRow;
  y: number;
  paymentHistory: Array<{ paid: boolean }>;
  hasAnyConsent: boolean;
}

function parseSamples(rows: CaseRow[]): ParsedCaseSample[] {
  return rows.map((row) => ({
    row,
    y: row.status === 'PAID' ? 0 : 1,
    paymentHistory: JSON.parse(row.payment_history_json || '[]') as Array<{ paid: boolean }>,
    hasAnyConsent:
      row.sms_consent === 1 ||
      row.whatsapp_consent === 1 ||
      row.email_consent === 1 ||
      row.call_consent === 1,
  }));
}

function computeAuc(preds: Array<{ prob: number; y: number }>): number {
  const pos = preds.filter((p) => p.y === 1);
  const neg = preds.filter((p) => p.y === 0);
  if (pos.length === 0 || neg.length === 0) return 0.5;

  const sorted = [...preds].sort((a, b) => a.prob - b.prob);
  let rankSumPos = 0;
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].prob === sorted[i].prob) {
      j++;
    }
    const avgRank = (i + 1 + (j + 1)) / 2;
    for (let k = i; k <= j; k++) {
      if (sorted[k].y === 1) rankSumPos += avgRank;
    }
    i = j + 1;
  }
  const u = rankSumPos - (pos.length * (pos.length + 1)) / 2;
  return Number((u / (pos.length * neg.length)).toFixed(4));
}

export function evaluateSplit(
  samples: ParsedCaseSample[],
  weights: ScoringWeightsConfig
): SplitMetrics {
  if (samples.length === 0) {
    return {
      sampleSize: 0,
      positiveRatePct: 0,
      auc: 0.5,
      brierScore: 0.25,
      precisionAtTop10Pct: 0,
      precisionAtTop100: 0,
      topDecileRecoveryCapturePct: 0,
    };
  }

  let brierSum = 0;
  let totalPos = 0;
  let totalExposure = 0;

  const scored = samples.map((s) => {
    const res = computeRiskScore(
      {
        dpd: s.row.dpd,
        missedEmiCount: s.row.missed_emi_count,
        brokenPtpCount: s.row.broken_ptp_count,
        noContactCount: s.row.no_contact_count,
        latestSentiment: s.row.latest_sentiment,
        hardshipFlag: s.row.hardship_flag === 1,
        loanType: s.row.loan_type,
        outstandingAmount: s.row.outstanding_amount,
        emiAmount: s.row.emi_amount,
        paymentHistory: s.paymentHistory,
      },
      weights
    );
    const prob = Math.min(0.99, Math.max(0.01, res.score / 100));
    brierSum += (prob - s.y) ** 2;
    if (s.y === 1) totalPos++;
    const overdue =
      s.row.overdue_amount > 0
        ? s.row.overdue_amount
        : computeOverdueAmount(s.row.emi_amount, s.row.missed_emi_count, s.row.outstanding_amount);
    totalExposure += overdue;
    return { prob, y: s.y, overdue };
  });

  const sortedByProb = [...scored].sort((a, b) => b.prob - a.prob);
  const top10Count = Math.max(1, Math.floor(sortedByProb.length * 0.1));
  const top100Count = Math.min(100, sortedByProb.length);

  const top10Pos = sortedByProb.slice(0, top10Count).filter((x) => x.y === 1).length;
  const top100Pos = sortedByProb.slice(0, top100Count).filter((x) => x.y === 1).length;
  const top10Exposure = sortedByProb.slice(0, top10Count).reduce((sum, x) => sum + x.overdue, 0);

  return {
    sampleSize: samples.length,
    positiveRatePct: Number(((totalPos / samples.length) * 100).toFixed(1)),
    auc: computeAuc(scored),
    brierScore: Number((brierSum / samples.length).toFixed(4)),
    precisionAtTop10Pct: Number(((top10Pos / top10Count) * 100).toFixed(1)),
    precisionAtTop100: Number(((top100Pos / top100Count) * 100).toFixed(1)),
    topDecileRecoveryCapturePct:
      totalExposure > 0 ? Number(((top10Exposure / totalExposure) * 100).toFixed(1)) : 0,
  };
}

function fitWeightsCoordinateSearch(
  trainSamples: ParsedCaseSample[],
  baseWeights: ScoringWeightsConfig
): ScoringWeightsConfig {
  if (trainSamples.length < 20) return { ...baseWeights };

  const bounds: Record<
    'brokenPtpWeight' | 'noContactWeight' | 'recentPaymentBonus' | 'hardshipWeight',
    { min: number; max: number; step: number }
  > = {
    brokenPtpWeight: { min: 4, max: 14, step: 0.5 },
    noContactWeight: { min: 1.5, max: 8, step: 0.5 },
    recentPaymentBonus: { min: -15, max: -2, step: 0.5 },
    hardshipWeight: { min: 1.5, max: 9, step: 0.5 },
  };

  const objective = (w: ScoringWeightsConfig) => {
    const m = evaluateSplit(trainSamples, w);
    const l2Penalty =
      0.0005 *
      ((w.brokenPtpWeight - baseWeights.brokenPtpWeight) ** 2 +
        (w.noContactWeight - baseWeights.noContactWeight) ** 2 +
        (w.recentPaymentBonus - baseWeights.recentPaymentBonus) ** 2 +
        (w.hardshipWeight - baseWeights.hardshipWeight) ** 2);
    return m.auc - 0.15 * m.brierScore - l2Penalty;
  };

  let best = { ...baseWeights };
  let bestObj = objective(best);

  const keys = Object.keys(bounds) as Array<keyof typeof bounds>;
  for (let pass = 0; pass < 2; pass++) {
    for (const key of keys) {
      const { min, max, step } = bounds[key];
      const candidates = [
        best[key] - step * 2,
        best[key] - step,
        best[key],
        best[key] + step,
        best[key] + step * 2,
      ];
      for (const rawVal of candidates) {
        const val = Number(Math.min(max, Math.max(min, rawVal)).toFixed(1));
        if (val === best[key]) continue;
        const next = { ...best, [key]: val };
        const obj = objective(next);
        if (obj > bestObj + 1e-5) {
          best = next;
          bestObj = obj;
        }
      }
    }
  }

  return best;
}

export function computeModelCard(
  db: Database.Database,
  user?: AuthUser,
  fairnessThresholdPct = 15
): ModelCardData {
  const scope = user ? buildCaseScopeSql(user, 'c') : { sql: '1=1', params: [] };
  const cases = db
    .prepare(
      `SELECT state, language, risk_score, channel, created_at
       FROM cases c
       WHERE (${scope.sql})
       ORDER BY created_at ASC`
    )
    .all(...scope.params) as Array<{
    state: string;
    language: string;
    risk_score: number;
    channel: string;
    created_at: string;
  }>;

  const total = cases.length;
  const splitIdx = Math.floor(total * 0.7);

  const aggregateBy = (key: 'state' | 'language'): FairnessGroupMetric[] => {
    const map = new Map<string, { count: number; riskSum: number; fieldCount: number }>();
    for (const c of cases) {
      const k = c[key] || 'unknown';
      const entry = map.get(k) || { count: 0, riskSum: 0, fieldCount: 0 };
      entry.count++;
      entry.riskSum += c.risk_score;
      if (c.channel === 'FIELD') entry.fieldCount++;
      map.set(k, entry);
    }
    return Array.from(map.entries())
      .map(([group, g]) => ({
        group,
        count: g.count,
        avgRiskScore: Number((g.riskSum / g.count).toFixed(1)),
        fieldRoutingRatePct: Number(((g.fieldCount / g.count) * 100).toFixed(1)),
      }))
      .sort((a, b) => b.count - a.count);
  };

  const byState = aggregateBy('state');
  const byLanguage = aggregateBy('language');

  const calcGaps = (groups: FairnessGroupMetric[]) => {
    const valid = groups.filter((g) => g.count >= 10);
    if (valid.length < 2) return { fieldGap: 0, riskGap: 0 };
    const fieldRates = valid.map((g) => g.fieldRoutingRatePct);
    const risks = valid.map((g) => g.avgRiskScore);
    return {
      fieldGap: Number((Math.max(...fieldRates) - Math.min(...fieldRates)).toFixed(1)),
      riskGap: Number((Math.max(...risks) - Math.min(...risks)).toFixed(1)),
    };
  };

  const stateGaps = calcGaps(byState);
  const langGaps = calcGaps(byLanguage);
  const flagged =
    stateGaps.fieldGap > fairnessThresholdPct || langGaps.fieldGap > fairnessThresholdPct;

  const scopeLabel =
    !user || user.role === 'EXECUTIVE'
      ? 'All Regions (5 States)'
      : `Scoped: ${user.regionStates.join(' + ') || user.state || 'Assigned Region'}`;

  return {
    scopeLabel,
    featuresUsed: [
      { name: 'dpd', description: 'Days Past Due (concave sqrt curve, capped)' },
      { name: 'missed_emi_count', description: 'Consecutive missed EMIs (diminishing returns)' },
      { name: 'broken_ptp_count', description: 'Historical broken Promises-to-Pay' },
      { name: 'no_contact_count', description: 'Unreachable outreach attempts' },
      { name: 'latest_sentiment', description: 'Multilingual borrower note sentiment (-1..+1)' },
      { name: 'hardship_flag', description: 'Verified financial hardship indicator' },
      { name: 'loan_type', description: 'Personal Loan vs Two-Wheeler segment offset' },
      { name: 'overdue_ratio', description: 'Overdue-to-EMI exposure ratio' },
      { name: 'payment_history', description: 'Prior 6-cycle repayment consistency' },
    ],
    explainabilityMethod:
      'Bounded additive factor attribution (per-feature delta reasons stored on every case) paired with logistic prior calibration.',
    dataWindow: {
      from: cases[0]?.created_at || '',
      to: cases[cases.length - 1]?.created_at || '',
      totalCases: total,
      trainCases: splitIdx,
      heldOutCases: total - splitIdx,
    },
    limitations: [
      'Trained and backtested on synthetic seeded portfolio data (PRNG 20260512), not live bureau or bank CBS history.',
      'Demographic attributes (gender, caste, religion) are excluded from scoring; state/language parity is monitored via the Fairness Check.',
      'Requires human-in-the-loop Manager/Executive approval before any weight update is applied.',
    ],
    fairnessCheck: {
      thresholdPct: fairnessThresholdPct,
      byState,
      byLanguage,
      maxStateFieldGapPct: stateGaps.fieldGap,
      maxLanguageFieldGapPct: langGaps.fieldGap,
      maxStateRiskGap: stateGaps.riskGap,
      maxLanguageRiskGap: langGaps.riskGap,
      status: flagged ? 'FLAGGED' : 'PASS',
      summary: flagged
        ? `Field-routing gap exceeds ${fairnessThresholdPct}% threshold (State gap: ${stateGaps.fieldGap}%, Language gap: ${langGaps.fieldGap}%). Review regional DPD mix before applying.`
        : `Within ${fairnessThresholdPct}% parity threshold across groups with n≥10 (State field gap: ${stateGaps.fieldGap}%, Language field gap: ${langGaps.fieldGap}%).`,
    },
  };
}

export function generateLearningProposal(
  db: Database.Database,
  user?: AuthUser
): ModelProposalRecord {
  const beforeWeights = getConfigValue<ScoringWeightsConfig>(db, 'scoring_weights');
  const channelCfg = getConfigValue<ChannelConfig>(db, 'channel_config');
  const scope = user ? buildCaseScopeSql(user, 'c') : { sql: '1=1', params: [] };

  const scopedCases = db
    .prepare(`SELECT * FROM cases c WHERE (${scope.sql}) ORDER BY c.created_at ASC`)
    .all(...scope.params) as CaseRow[];

  const ptpStats = db
    .prepare(
      `SELECT
        SUM(CASE WHEN p.status = 'KEPT' THEN 1 ELSE 0 END) as keptCount,
        SUM(CASE WHEN p.status = 'BROKEN' THEN 1 ELSE 0 END) as brokenCount
       FROM promises p
       JOIN cases c ON c.id = p.case_id
       WHERE (${scope.sql})`
    )
    .get(...scope.params) as { keptCount: number | null; brokenCount: number | null };

  const nbaStats = db
    .prepare(
      `SELECT
        COUNT(*) as totalDecisions,
        SUM(CASE WHEN n.decision = 'OVERRIDDEN' THEN 1 ELSE 0 END) as overrideCount
       FROM nba_overrides n
       JOIN cases c ON c.id = n.case_id
       WHERE (${scope.sql})`
    )
    .get(...scope.params) as { totalDecisions: number; overrideCount: number | null };

  const samples = parseSamples(scopedCases);
  const splitIdx = Math.max(1, Math.floor(samples.length * 0.7));
  const trainSamples = samples.slice(0, splitIdx);
  const heldOutSamples = samples.slice(splitIdx);

  const candidateWeights = fitWeightsCoordinateSearch(trainSamples, beforeWeights);
  const heldOutBefore = evaluateSplit(heldOutSamples, beforeWeights);
  const heldOutAfter = evaluateSplit(heldOutSamples, candidateWeights);

  const improved =
    heldOutAfter.auc > heldOutBefore.auc + 0.0003 ||
    (heldOutAfter.auc >= heldOutBefore.auc &&
      heldOutAfter.brierScore < heldOutBefore.brierScore - 0.0005);

  const afterWeights = improved ? candidateWeights : { ...beforeWeights };
  const finalHeldOutAfter = improved ? heldOutAfter : heldOutBefore;

  const backtest: BacktestComparison = {
    trainSize: trainSamples.length,
    heldOutSize: heldOutSamples.length,
    splitCutoffDate: heldOutSamples[0]?.row.created_at || new Date().toISOString(),
    recommendation: improved ? 'PROPOSE_UPDATE' : 'NO_CHANGE_RECOMMENDED',
    recommendationReason: improved
      ? `Coordinate search on ${trainSamples.length} training cases improved held-out AUC (${heldOutBefore.auc} → ${heldOutAfter.auc}) on ${heldOutSamples.length} out-of-time cases.`
      : `No change recommended: candidate weights did not improve held-out AUC (${heldOutBefore.auc} vs ${heldOutAfter.auc}) or Brier (${heldOutBefore.brierScore} vs ${heldOutAfter.brierScore}) on ${heldOutSamples.length} out-of-time cases.`,
    before: heldOutBefore,
    after: finalHeldOutAfter,
  };

  const keptCount = ptpStats.keptCount || 0;
  const brokenCount = ptpStats.brokenCount || 0;
  const ptpSampleSize = keptCount + brokenCount;
  const ptpKeptRatePct =
    ptpSampleSize >= 5 ? Number(((keptCount / ptpSampleSize) * 100).toFixed(1)) : null;

  const hardshipCases = scopedCases.filter((c) => c.hardship_flag === 1);
  const hardshipCuredOrAssisted = hardshipCases.filter(
    (c) => c.status === 'PAID' || c.status === 'RESTRUCTURE' || c.channel === 'ASSISTED_RESTRUCTURE'
  ).length;
  const hardshipEngagePct =
    hardshipCases.length > 0
      ? Number(((hardshipCuredOrAssisted / hardshipCases.length) * 100).toFixed(1))
      : 0;

  const describeHardshipMove = () => {
    const diff = afterWeights.hardshipWeight - beforeWeights.hardshipWeight;
    if (Math.abs(diff) < 0.05) {
      return `Held-out backtest showed no gain from shifting hardshipWeight (${hardshipCases.length} hardship cases, ${hardshipEngagePct}% engaged/restructured); keeping current weight.`;
    }
    if (diff < 0) {
      return `Training fit lowered hardshipWeight (${beforeWeights.hardshipWeight} → ${afterWeights.hardshipWeight}) because ${hardshipEngagePct}% (${hardshipCuredOrAssisted}/${hardshipCases.length}) of hardship cases engaged via Care Queue/restructuring rather than defaulting; prevents over-scoring cooperative hardship borrowers.`;
    }
    return `Training fit raised hardshipWeight (${beforeWeights.hardshipWeight} → ${afterWeights.hardshipWeight}) because ${hardshipCases.length - hardshipCuredOrAssisted}/${hardshipCases.length} hardship cases remained unresolved in the training window, while Care Queue soft-touch rules remain enforced.`;
  };

  const explanation: ModelProposalRecord['explanation'] = [
    {
      parameter: 'brokenPtpWeight',
      before: beforeWeights.brokenPtpWeight,
      after: afterWeights.brokenPtpWeight,
      evidence:
        afterWeights.brokenPtpWeight === beforeWeights.brokenPtpWeight
          ? `Held-out validation kept brokenPtpWeight unchanged (${ptpKeptRatePct !== null ? `PTP kept ${ptpKeptRatePct}% across n=${ptpSampleSize}` : `n=${ptpSampleSize}`}).`
          : `Regularised coordinate search on n=${trainSamples.length} training cases adjusted brokenPtpWeight (${beforeWeights.brokenPtpWeight} → ${afterWeights.brokenPtpWeight}) to improve out-of-time risk separation.`,
    },
    {
      parameter: 'noContactWeight',
      before: beforeWeights.noContactWeight,
      after: afterWeights.noContactWeight,
      evidence:
        afterWeights.noContactWeight === beforeWeights.noContactWeight
          ? 'Held-out validation kept noContactWeight unchanged.'
          : `Training split fit adjusted noContactWeight (${beforeWeights.noContactWeight} → ${afterWeights.noContactWeight}) based on unreachable-account persistence.`,
    },
    {
      parameter: 'recentPaymentBonus',
      before: beforeWeights.recentPaymentBonus,
      after: afterWeights.recentPaymentBonus,
      evidence:
        afterWeights.recentPaymentBonus === beforeWeights.recentPaymentBonus
          ? 'Held-out validation kept recentPaymentBonus unchanged.'
          : `Training split fit adjusted recentPaymentBonus (${beforeWeights.recentPaymentBonus} → ${afterWeights.recentPaymentBonus}) reflecting recent-payment cure retention.`,
    },
    {
      parameter: 'hardshipWeight',
      before: beforeWeights.hardshipWeight,
      after: afterWeights.hardshipWeight,
      evidence: describeHardshipMove(),
    },
  ];

  const activeCases = scopedCases.filter((c) => c.status !== 'PAID').slice(0, 500);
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
    casesAnalyzed: scopedCases.length,
    avgScoreDelta: activeCases.length > 0 ? Number((deltaSum / activeCases.length).toFixed(2)) : 0,
    channelShiftsToField: shiftsToField,
    channelShiftsToDigital: shiftsToDigital,
    ptpKeptRatePct,
    ptpSampleSize,
    nbaOverrideCount: nbaStats.overrideCount || 0,
    backtest,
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
        impact_summary_json: string;
      }
    | undefined;

  if (!row) {
    throw new Error('Pending model proposal not found');
  }

  const afterWeights = JSON.parse(row.after_weights_json) as ScoringWeightsConfig;
  const beforeWeights = JSON.parse(row.before_weights_json) as ScoringWeightsConfig;
  const impactSummary = JSON.parse(row.impact_summary_json || '{}');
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
    after: {
      afterWeights,
      reviewNote,
      reScoredCases: cases.length,
      backtestMetrics: impactSummary.backtest || null,
    },
    ipAddress,
    userAgent,
  });

  return { updatedCases: cases.length };
}

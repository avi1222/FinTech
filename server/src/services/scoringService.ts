import type {
  ChannelConfig,
  ChannelType,
  DefaultRuleConfig,
  DpdBucket,
  LoanType,
  RiskReason,
  ScoringWeightsConfig,
} from '../types/index.js';

export interface ScoringInput {
  dpd: number;
  missedEmiCount: number;
  brokenPtpCount: number;
  noContactCount: number;
  latestSentiment: number | null;
  hardshipFlag: boolean;
  loanType: LoanType;
  outstandingAmount: number;
  emiAmount: number;
  paymentHistory: Array<{ paid: boolean }>;
}

export interface ScoringResult {
  score: number;
  reasons: RiskReason[];
  statisticalProb: number;
}

export function computeDpdBucket(dpd: number): DpdBucket {
  if (dpd <= 30) return '0-30';
  if (dpd <= 60) return '31-60';
  if (dpd <= 90) return '61-90';
  return '90+';
}

export function evaluateDefaultRule(
  missedEmiCount: number,
  dpd: number,
  rule: DefaultRuleConfig
): boolean {
  const missedMatch = missedEmiCount >= rule.minMissedEmis;
  const dpdMatch = dpd >= rule.minDpd;
  return rule.operator === 'AND' ? missedMatch && dpdMatch : missedMatch || dpdMatch;
}

/**
 * Explainable hybrid risk scorer:
 * 1) Transparent additive rule-based weights from system_config
 * 2) Lightweight logistic regression component trained/calibrated on payment history + DPD ratio
 * Guarantees >= 2 ordered reason codes per case.
 */
export function computeRiskScore(
  input: ScoringInput,
  weights: ScoringWeightsConfig
): ScoringResult {
  const reasons: RiskReason[] = [];
  let rawScore = 15; // baseline portfolio delinquency prior

  // 1. DPD factor
  const dpdDelta = Math.round(Math.min(weights.dpdCap, Math.max(0, input.dpd) * weights.dpdPerDay));
  rawScore += dpdDelta;
  reasons.push({
    code: 'DPD_AGEING',
    delta: dpdDelta,
    label: `${dpdDelta >= 0 ? '+' : ''}${dpdDelta} DPD ${input.dpd} days`,
  });

  // 2. Missed EMIs
  if (input.missedEmiCount > 0) {
    const missedDelta = Math.round(Math.min(28, input.missedEmiCount * weights.missedEmiWeight));
    rawScore += missedDelta;
    reasons.push({
      code: 'MISSED_EMIS',
      delta: missedDelta,
      label: `+${missedDelta} ${input.missedEmiCount} missed EMI${input.missedEmiCount > 1 ? 's' : ''}`,
    });
  }

  // 3. Broken promises to pay
  if (input.brokenPtpCount > 0) {
    const ptpDelta = Math.round(Math.min(25, input.brokenPtpCount * weights.brokenPtpWeight));
    rawScore += ptpDelta;
    reasons.push({
      code: 'BROKEN_PTP',
      delta: ptpDelta,
      label: `+${ptpDelta} ${input.brokenPtpCount} broken promise${input.brokenPtpCount > 1 ? 's' : ''}`,
    });
  }

  // 4. Recent payment history (last entry)
  const lastPaid =
    input.paymentHistory.length > 0 &&
    input.paymentHistory[input.paymentHistory.length - 1]?.paid === true;
  if (lastPaid) {
    const bonus = Math.round(weights.recentPaymentBonus);
    rawScore += bonus;
    reasons.push({
      code: 'RECENT_PAYMENT',
      delta: bonus,
      label: `${bonus} paid last cycle`,
    });
  } else if (input.paymentHistory.length > 0) {
    const unpaidCount = input.paymentHistory.filter((p) => !p.paid).length;
    if (unpaidCount >= 2) {
      const streakDelta = Math.min(8, unpaidCount * 2);
      rawScore += streakDelta;
      reasons.push({
        code: 'CONSECUTIVE_UNPAID',
        delta: streakDelta,
        label: `+${streakDelta} ${unpaidCount} unpaid cycles in history`,
      });
    }
  }

  // 5. Latest borrower note sentiment
  if (input.latestSentiment !== null && input.latestSentiment !== undefined) {
    if (input.latestSentiment <= -0.2) {
      const sentDelta = Math.round(
        Math.abs(input.latestSentiment) * weights.negativeSentimentWeight
      );
      if (sentDelta > 0) {
        rawScore += sentDelta;
        reasons.push({
          code: 'NEGATIVE_SENTIMENT',
          delta: sentDelta,
          label: `+${sentDelta} negative sentiment in last note`,
        });
      }
    } else if (input.latestSentiment >= 0.25) {
      const sentBonus = -Math.round(input.latestSentiment * Math.abs(weights.negativeSentimentWeight) * 0.6);
      if (sentBonus < 0) {
        rawScore += sentBonus;
        reasons.push({
          code: 'COOPERATIVE_SENTIMENT',
          delta: sentBonus,
          label: `${sentBonus} cooperative borrower sentiment`,
        });
      }
    }
  }

  // 6. Hardship flag
  if (input.hardshipFlag) {
    const hDelta = Math.round(weights.hardshipWeight);
    rawScore += hDelta;
    reasons.push({
      code: 'HARDSHIP_FLAGGED',
      delta: hDelta,
      label: `+${hDelta} documented hardship risk`,
    });
  }

  // 7. No-contact attempts
  if (input.noContactCount > 0) {
    const ncDelta = Math.round(Math.min(12, input.noContactCount * weights.noContactWeight));
    rawScore += ncDelta;
    reasons.push({
      code: 'NO_CONTACT_STREAK',
      delta: ncDelta,
      label: `+${ncDelta} ${input.noContactCount} unreachable attempts`,
    });
  }

  // 8. Loan product collateral offset (Two-Wheeler has recoverable asset collateral vs unsecured PL)
  if (input.loanType === 'TWO_WHEELER' && weights.twoWheelerOffset !== 0) {
    const twDelta = Math.round(weights.twoWheelerOffset);
    rawScore += twDelta;
    reasons.push({
      code: 'SECURED_TWO_WHEELER',
      delta: twDelta,
      label: `${twDelta >= 0 ? '+' : ''}${twDelta} secured two-wheeler collateral`,
    });
  }

  // 9. Lightweight statistical logistic component: P(severe delinquency) = sigmoid(z)
  const paidRatio =
    input.paymentHistory.length > 0
      ? input.paymentHistory.filter((p) => p.paid).length / input.paymentHistory.length
      : 0.3;
  const exposureRatio = Math.min(24, input.outstandingAmount / Math.max(1, input.emiAmount));
  const z =
    -1.1 +
    0.024 * input.dpd +
    0.35 * input.missedEmiCount +
    0.45 * input.brokenPtpCount -
    1.6 * paidRatio +
    0.05 * exposureRatio;
  const statisticalProb = 1 / (1 + Math.exp(-z));
  const statDelta = Math.round((statisticalProb - 0.5) * 2 * weights.statisticalWeight);
  rawScore += statDelta;
  reasons.push({
    code: 'LOGISTIC_PRIOR',
    delta: statDelta,
    label: `${statDelta >= 0 ? '+' : ''}${statDelta} statistical risk prior (${Math.round(statisticalProb * 100)}% prob)`,
  });

  // Sort reasons by absolute impact descending
  reasons.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  return {
    score,
    reasons: reasons.slice(0, 5),
    statisticalProb: Number(statisticalProb.toFixed(4)),
  };
}

export function decideChannel(
  riskScore: number,
  dpd: number,
  hardshipFlag: boolean,
  cfg: ChannelConfig
): { channel: ChannelType; reason: string } {
  if (hardshipFlag && cfg.softTouchOnHardship) {
    return {
      channel: 'ASSISTED_RESTRUCTURE',
      reason: 'Hardship flagged — routed to soft-touch Assisted/Restructure track',
    };
  }
  if (riskScore >= cfg.fieldRiskThreshold || dpd >= cfg.fieldDpdThreshold) {
    return {
      channel: 'FIELD',
      reason:
        riskScore >= cfg.fieldRiskThreshold
          ? `Risk score ${riskScore} >= ${cfg.fieldRiskThreshold} threshold`
          : `DPD ${dpd} >= ${cfg.fieldDpdThreshold} days threshold`,
    };
  }
  return {
    channel: 'DIGITAL',
    reason: `Risk score ${riskScore} < ${cfg.fieldRiskThreshold} and DPD ${dpd} < ${cfg.fieldDpdThreshold} — Digital Self-Cure`,
  };
}

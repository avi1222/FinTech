import type {
  CaseStatus,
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

export interface PriorityInput {
  riskScore: number;
  status: CaseStatus;
  overdueAmount: number;
  outstandingAmount: number;
  noContactCount: number;
  hardshipFlag: boolean;
  hasAnyConsent: boolean;
}

export interface PriorityResult {
  priorityScore: number;
  recoverableFactor: number;
  contactabilityFactor: number;
  policyAllowedFactor: number;
}

export interface NextBestActionSummary {
  action: string;
  actionCode: string;
  timing: string;
  confidence: number;
  policyStatus: 'ALLOWED' | 'HOLD_DISPUTE' | 'CLOSED' | 'SOFT_TOUCH';
  reasons: string[];
}

export function computeDpdBucket(dpd: number): DpdBucket {
  if (dpd <= 30) return '0-30';
  if (dpd <= 60) return '31-60';
  if (dpd <= 90) return '61-90';
  return '90+';
}

export function computeOverdueAmount(
  emiAmount: number,
  missedEmiCount: number,
  outstandingAmount: number
): number {
  if (outstandingAmount <= 0 || missedEmiCount <= 0) return 0;
  return Math.min(outstandingAmount, Math.round(emiAmount * missedEmiCount));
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
 * Explainable hybrid risk scorer (calibrated 0..100 without saturation):
 * 1) Concave diminishing returns on DPD and missed EMIs so scores spread across 18..98
 * 2) Promise history, contactability, sentiment, ticket size, and recent cycle behavior
 * 3) Calibrated statistical logistic prior with payment-cycle sample size
 */
export function computeRiskScore(
  input: ScoringInput,
  weights: ScoringWeightsConfig
): ScoringResult {
  const reasons: RiskReason[] = [];
  let rawScore = 16; // baseline delinquency prior

  // 1. Concave DPD ageing factor (diminishing marginal impact past 60 DPD)
  const dpdRatio = 1 - Math.exp(-Math.max(0, input.dpd) / 55);
  const dpdScale = weights.dpdPerDay / 0.3;
  const dpdDelta = Math.round(Math.min(weights.dpdCap, weights.dpdCap * dpdRatio * dpdScale));
  rawScore += dpdDelta;
  reasons.push({
    code: 'DPD_AGEING',
    delta: dpdDelta,
    label: `${dpdDelta >= 0 ? '+' : ''}${dpdDelta} DPD ${input.dpd}d (diminishing curve)`,
  });

  // 2. Concave missed EMIs factor
  if (input.missedEmiCount > 0) {
    const missedDelta = Math.round(
      Math.min(20, Math.sqrt(input.missedEmiCount) * weights.missedEmiWeight * 1.1)
    );
    rawScore += missedDelta;
    reasons.push({
      code: 'MISSED_EMIS',
      delta: missedDelta,
      label: `+${missedDelta} ${input.missedEmiCount} missed EMI${input.missedEmiCount > 1 ? 's' : ''}`,
    });
  }

  // 3. Broken promises to pay (diminishing sqrt scaling)
  if (input.brokenPtpCount > 0) {
    const ptpDelta = Math.round(
      Math.min(18, Math.sqrt(input.brokenPtpCount) * weights.brokenPtpWeight * 1.15)
    );
    rawScore += ptpDelta;
    reasons.push({
      code: 'BROKEN_PTP',
      delta: ptpDelta,
      label: `+${ptpDelta} ${input.brokenPtpCount} broken promise${input.brokenPtpCount > 1 ? 's' : ''}`,
    });
  }

  // 4. Ticket size / exposure factor
  if (input.outstandingAmount >= 150000) {
    rawScore += 5;
    reasons.push({
      code: 'TICKET_EXPOSURE',
      delta: 5,
      label: '+5 high principal exposure (>= ₹1.5L)',
    });
  } else if (input.outstandingAmount >= 75000) {
    rawScore += 3;
    reasons.push({
      code: 'TICKET_EXPOSURE',
      delta: 3,
      label: '+3 mid-high principal exposure',
    });
  } else if (input.outstandingAmount <= 15000) {
    rawScore -= 2;
    reasons.push({
      code: 'TICKET_EXPOSURE',
      delta: -2,
      label: '-2 small-ticket quick cure profile',
    });
  }

  // 5. Recent payment history (last cycle & streak)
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
      const streakDelta = Math.min(7, unpaidCount * 2);
      rawScore += streakDelta;
      reasons.push({
        code: 'CONSECUTIVE_UNPAID',
        delta: streakDelta,
        label: `+${streakDelta} ${unpaidCount} unpaid cycles in history`,
      });
    }
  }

  // 6. Latest borrower note sentiment
  if (input.latestSentiment !== null && input.latestSentiment !== undefined) {
    if (input.latestSentiment < -0.2) {
      const sentDelta = Math.round(
        Math.abs(input.latestSentiment) * weights.negativeSentimentWeight
      );
      if (sentDelta > 0) {
        rawScore += sentDelta;
        reasons.push({
          code: 'NEGATIVE_SENTIMENT',
          delta: sentDelta,
          label: `+${sentDelta} negative sentiment (${input.latestSentiment.toFixed(2)})`,
        });
      }
    } else if (input.latestSentiment > 0.2) {
      const sentBonus = -Math.round(
        input.latestSentiment * Math.abs(weights.negativeSentimentWeight) * 0.65
      );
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

  // 7. Hardship flag
  if (input.hardshipFlag) {
    const hDelta = Math.round(weights.hardshipWeight);
    rawScore += hDelta;
    reasons.push({
      code: 'HARDSHIP_FLAGGED',
      delta: hDelta,
      label: `+${hDelta} documented hardship risk`,
    });
  }

  // 8. No-contact attempts (diminishing)
  if (input.noContactCount > 0) {
    const ncDelta = Math.round(Math.min(10, Math.sqrt(input.noContactCount) * weights.noContactWeight * 1.4));
    rawScore += ncDelta;
    reasons.push({
      code: 'NO_CONTACT_STREAK',
      delta: ncDelta,
      label: `+${ncDelta} ${input.noContactCount} unreachable attempts`,
    });
  }

  // 9. Loan product collateral offset
  if (input.loanType === 'TWO_WHEELER' && weights.twoWheelerOffset !== 0) {
    const twDelta = Math.round(weights.twoWheelerOffset);
    rawScore += twDelta;
    reasons.push({
      code: 'SECURED_TWO_WHEELER',
      delta: twDelta,
      label: `${twDelta >= 0 ? '+' : ''}${twDelta} secured two-wheeler collateral`,
    });
  }

  // 10. Calibrated statistical logistic prior: P(non-recovery) = sigmoid(z)
  // Centered so portfolio probabilities span ~14% to ~88% rather than saturating at 98%.
  const cycleCount = input.paymentHistory.length;
  const paidRatio =
    cycleCount > 0
      ? input.paymentHistory.filter((p) => p.paid).length / cycleCount
      : 0.35;
  const exposureRatio = Math.min(12, input.outstandingAmount / Math.max(1, input.emiAmount));
  const z =
    -1.75 +
    0.013 * Math.min(140, input.dpd) +
    0.26 * Math.sqrt(Math.max(0, input.missedEmiCount)) +
    0.34 * Math.sqrt(Math.max(0, input.brokenPtpCount)) -
    1.55 * paidRatio +
    0.04 * exposureRatio;
  const statisticalProb = 1 / (1 + Math.exp(-z));
  const statDelta = Math.round((statisticalProb - 0.5) * 2 * weights.statisticalWeight);
  rawScore += statDelta;
  reasons.push({
    code: 'LOGISTIC_PRIOR',
    delta: statDelta,
    label: `${statDelta >= 0 ? '+' : ''}${statDelta} statistical prior (${Math.round(
      statisticalProb * 100
    )}% prob, n=${cycleCount} cycles)`,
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

/**
 * Priority Score (action rank) = Risk × Recoverable Value × Contactability × Policy Allowed
 * Separates "how risky" from "which account should be acted on right now".
 */
export function computePriorityScore(input: PriorityInput): PriorityResult {
  const policyAllowedFactor =
    input.status === 'PAID' || input.status === 'DISPUTED'
      ? 0
      : input.hardshipFlag || input.status === 'RESTRUCTURE'
        ? 0.52
        : input.status === 'PAYMENT_PENDING'
          ? 0.35
          : input.status === 'PROMISED'
            ? 0.68
            : 1.0;

  const valueBase = Math.max(1000, input.overdueAmount || input.outstandingAmount);
  const recoverableFactor = Number(
    Math.min(1.15, 0.72 + 0.43 * Math.min(1, Math.log10(valueBase) / 5.2)).toFixed(3)
  );

  const contactPenalty = Math.min(0.45, input.noContactCount * 0.1);
  const consentBonus = input.hasAnyConsent ? 0.05 : -0.2;
  const contactabilityFactor = Number(
    Math.max(0.35, Math.min(1.05, 1.0 - contactPenalty + consentBonus)).toFixed(3)
  );

  const rawPriority =
    input.riskScore * recoverableFactor * contactabilityFactor * policyAllowedFactor;

  return {
    priorityScore: Number(Math.max(0, Math.min(100, rawPriority)).toFixed(1)),
    recoverableFactor,
    contactabilityFactor,
    policyAllowedFactor,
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

export function computeNextBestAction(params: {
  status: CaseStatus;
  channel: ChannelType;
  riskScore: number;
  priorityScore: number;
  dpd: number;
  overdueAmount: number;
  hardshipFlag: boolean;
  brokenPtpCount: number;
  noContactCount: number;
  latestSentiment: number | null;
  language: string;
}): NextBestActionSummary {
  if (params.status === 'PAID') {
    return {
      action: 'Close & issue digital receipt',
      actionCode: 'CLOSED_RECEIPT',
      timing: 'Completed',
      confidence: 0.99,
      policyStatus: 'CLOSED',
      reasons: ['Account settled via verified payment', 'Outreach closed under compliance guard'],
    };
  }
  if (params.status === 'DISPUTED') {
    return {
      action: 'Hold outreach — route to L2 dispute owner',
      actionCode: 'DISPUTE_HOLD_REVIEW',
      timing: 'Within 48h SLA',
      confidence: 0.96,
      policyStatus: 'HOLD_DISPUTE',
      reasons: [
        'Active DISPUTE_HOLD blocks all outbound collection actions',
        'Assign dispute evidence verification to L2 Manager',
      ],
    };
  }
  if (params.status === 'PAYMENT_PENDING') {
    return {
      action: 'Wait for gateway webhook confirmation',
      actionCode: 'AWAIT_WEBHOOK',
      timing: 'Pending confirmation',
      confidence: 0.94,
      policyStatus: 'ALLOWED',
      reasons: [
        'Payment initiated — awaiting HMAC-verified settlement',
        'Avoid duplicate payment requests until webhook resolves',
      ],
    };
  }
  if (params.hardshipFlag || params.status === 'RESTRUCTURE' || params.channel === 'ASSISTED_RESTRUCTURE') {
    return {
      action: 'Care call + restructuring offer (needs manager approval)',
      actionCode: 'CARE_RESTRUCTURE_OFFER',
      timing: '10:00–13:00 IST (soft touch)',
      confidence: 0.84,
      policyStatus: 'SOFT_TOUCH',
      reasons: [
        'Hardship flagged — excluded from field chase queue',
        `Overdue now ₹${Math.round(params.overdueAmount).toLocaleString('en-IN')} eligible for step-up plan (requires L2/L1 approval)`,
        'Firm/escalation templates blocked by HARDSHIP_SOFT_TOUCH',
      ],
    };
  }
  if (params.status === 'PROMISED') {
    return {
      action: 'Reminder call + localized WhatsApp link',
      actionCode: 'PTP_SOFT_REMINDER',
      timing: '09:30–11:30 IST on due date',
      confidence: 0.86,
      policyStatus: 'ALLOWED',
      reasons: [
        'Active promise-to-pay recorded on account',
        `Localized (${params.language.toUpperCase()}) UPI link boosts self-cure`,
        'Avoid high-cost field dispatch while PTP is active',
      ],
    };
  }
  if (params.channel === 'FIELD' && params.noContactCount >= 2) {
    return {
      action: 'Address verification visit (GPS check-in)',
      actionCode: 'FIELD_VISIT_VERIFY',
      timing: '10:00–17:00 IST (local cluster)',
      confidence: 0.82,
      policyStatus: 'ALLOWED',
      reasons: [
        `${params.noContactCount} unreachable call attempts logged`,
        `Priority ${params.priorityScore} · Risk ${params.riskScore} (${params.dpd} DPD)`,
        'High recoverable overdue warrants field route stop',
      ],
    };
  }
  if (params.channel === 'FIELD') {
    return {
      action:
        params.brokenPtpCount > 0
          ? 'Field visit (broken promise escalation)'
          : 'Pre-visit call + UPI link or spot collection',
      actionCode: params.brokenPtpCount > 0 ? 'ESCALATED_FIELD_FOLLOWUP' : 'FIELD_CALL_FIRST',
      timing: '10:00–16:00 IST',
      confidence: 0.8,
      policyStatus: 'ALLOWED',
      reasons: [
        params.brokenPtpCount > 0
          ? `${params.brokenPtpCount} broken promise(s) on record`
          : `Risk ${params.riskScore} / ${params.dpd} DPD routed to Field`,
        `Overdue now ₹${Math.round(params.overdueAmount).toLocaleString('en-IN')}`,
        'Respects 08:00–19:00 IST window & weekly cap',
      ],
    };
  }
  return {
    action: `Send localized ${params.language.toUpperCase()} WhatsApp UPI link`,
    actionCode: 'DIGITAL_NUDGE_UPI',
    timing: '10:30–12:30 IST (peak UPI cure)',
    confidence: 0.88,
    policyStatus: 'ALLOWED',
    reasons: [
      `Low-cost Digital Self-Cure profile (Risk ${params.riskScore})`,
      `Overdue now ₹${Math.round(params.overdueAmount).toLocaleString('en-IN')}`,
      params.latestSentiment !== null && params.latestSentiment > 0.2
        ? 'Cooperative borrower sentiment detected'
        : 'Within weekly nudge frequency cap',
    ],
  };
}

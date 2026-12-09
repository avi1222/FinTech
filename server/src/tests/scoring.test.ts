import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../db/migrations.js';
import {
  computeDpdBucket,
  computeRiskScore,
  decideChannel,
  evaluateDefaultRule,
} from '../services/scoringService.js';

describe('Explainable Risk Scoring & Default Classification', () => {
  it('computes DPD buckets accurately', () => {
    expect(computeDpdBucket(12)).toBe('0-30');
    expect(computeDpdBucket(30)).toBe('0-30');
    expect(computeDpdBucket(31)).toBe('31-60');
    expect(computeDpdBucket(60)).toBe('31-60');
    expect(computeDpdBucket(61)).toBe('61-90');
    expect(computeDpdBucket(90)).toBe('61-90');
    expect(computeDpdBucket(91)).toBe('90+');
  });

  it('evaluates configurable default rules with OR and AND operators', () => {
    expect(evaluateDefaultRule(2, 10, { minMissedEmis: 2, minDpd: 31, operator: 'OR' })).toBe(true);
    expect(evaluateDefaultRule(1, 35, { minMissedEmis: 2, minDpd: 31, operator: 'OR' })).toBe(true);
    expect(evaluateDefaultRule(1, 20, { minMissedEmis: 2, minDpd: 31, operator: 'OR' })).toBe(false);
    expect(evaluateDefaultRule(2, 20, { minMissedEmis: 2, minDpd: 31, operator: 'AND' })).toBe(false);
    expect(evaluateDefaultRule(2, 35, { minMissedEmis: 2, minDpd: 31, operator: 'AND' })).toBe(true);
  });

  it('produces 0-100 score and at least 2 ordered reason codes', () => {
    const res = computeRiskScore(
      {
        dpd: 64,
        missedEmiCount: 3,
        brokenPtpCount: 2,
        noContactCount: 1,
        latestSentiment: -0.7,
        hardshipFlag: true,
        loanType: 'PERSONAL_LOAN',
        outstandingAmount: 55000,
        emiAmount: 11000,
        paymentHistory: [{ paid: false }, { paid: false }],
      },
      DEFAULT_CONFIG.scoring_weights
    );

    expect(res.score).toBeGreaterThanOrEqual(0);
    expect(res.score).toBeLessThanOrEqual(100);
    expect(res.reasons.length).toBeGreaterThanOrEqual(2);
    // Ordered by abs(delta) desc
    for (let i = 1; i < res.reasons.length; i++) {
      expect(Math.abs(res.reasons[i - 1].delta)).toBeGreaterThanOrEqual(
        Math.abs(res.reasons[i].delta)
      );
    }
  });

  it('gives lower score when borrower paid last month and has cooperative sentiment', () => {
    const lowRisk = computeRiskScore(
      {
        dpd: 10,
        missedEmiCount: 1,
        brokenPtpCount: 0,
        noContactCount: 0,
        latestSentiment: 0.6,
        hardshipFlag: false,
        loanType: 'TWO_WHEELER',
        outstandingAmount: 6000,
        emiAmount: 3000,
        paymentHistory: [{ paid: true }, { paid: true }],
      },
      DEFAULT_CONFIG.scoring_weights
    );
    expect(lowRisk.score).toBeLessThan(50);
    expect(lowRisk.reasons.some((r) => r.code === 'RECENT_PAYMENT')).toBe(true);
  });

  it('routes hardship cases to ASSISTED_RESTRUCTURE and high-risk to FIELD', () => {
    const hardship = decideChannel(82, 70, true, DEFAULT_CONFIG.channel_config);
    expect(hardship.channel).toBe('ASSISTED_RESTRUCTURE');

    const field = decideChannel(75, 50, false, DEFAULT_CONFIG.channel_config);
    expect(field.channel).toBe('FIELD');

    const digital = decideChannel(35, 18, false, DEFAULT_CONFIG.channel_config);
    expect(digital.channel).toBe('DIGITAL');
  });
});

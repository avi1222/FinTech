import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../db/migrations.js';
import {
  computeNextBestAction,
  computePriorityScore,
  computeRiskScore,
} from '../services/scoringService.js';

describe('Bounded Risk Score, Priority Rank & Next-Best-Action', () => {
  it('applies diminishing returns and avoids 100-saturation across varied cases', () => {
    const moderate = computeRiskScore(
      {
        dpd: 45,
        missedEmiCount: 2,
        brokenPtpCount: 1,
        noContactCount: 1,
        outstandingAmount: 42000,
        emiAmount: 8500,
        paymentHistory: [{ month: '2026-01', paid: true }, { month: '2026-02', paid: false }],
        latestSentiment: -0.1,
      },
      DEFAULT_CONFIG.scoring_weights
    );
    const high = computeRiskScore(
      {
        dpd: 140,
        missedEmiCount: 6,
        brokenPtpCount: 4,
        noContactCount: 3,
        outstandingAmount: 190000,
        emiAmount: 15000,
        paymentHistory: [{ month: '2026-01', paid: false }, { month: '2026-02', paid: false }],
        latestSentiment: -0.7,
      },
      DEFAULT_CONFIG.scoring_weights
    );

    expect(moderate.score).toBeGreaterThan(20);
    expect(moderate.score).toBeLessThan(75);
    expect(high.score).toBeGreaterThan(moderate.score);
    expect(high.score).toBeLessThanOrEqual(100);
    expect(moderate.statisticalProb).toBeGreaterThan(0);
    expect(moderate.statisticalProb).toBeLessThan(0.95);
  });

  it('separates priority rank from raw risk by policy, value, and contactability', () => {
    const overdueHighValue = computePriorityScore({
      riskScore: 70,
      overdueAmount: 90000,
      outstandingAmount: 180000,
      noContactCount: 0,
      hasAnyConsent: true,
      hardshipFlag: false,
      status: 'OVERDUE',
    });
    const disputedSameRisk = computePriorityScore({
      riskScore: 70,
      overdueAmount: 90000,
      outstandingAmount: 180000,
      noContactCount: 0,
      hasAnyConsent: true,
      hardshipFlag: false,
      status: 'DISPUTED',
    });
    const hardshipSameRisk = computePriorityScore({
      riskScore: 70,
      overdueAmount: 90000,
      outstandingAmount: 180000,
      noContactCount: 0,
      hasAnyConsent: true,
      hardshipFlag: true,
      status: 'RESTRUCTURE',
    });

    expect(overdueHighValue.priorityScore).toBeGreaterThan(hardshipSameRisk.priorityScore);
    expect(disputedSameRisk.priorityScore).toBe(0);
  });

  it('produces policy-aligned Next-Best-Action across case states', () => {
    const disputed = computeNextBestAction({
      status: 'DISPUTED',
      channel: 'FIELD',
      riskScore: 80,
      priorityScore: 0,
      dpd: 90,
      overdueAmount: 40000,
      hardshipFlag: false,
      brokenPtpCount: 2,
      noContactCount: 1,
      latestSentiment: -0.5,
      language: 'en',
    });
    expect(disputed.policyStatus).toBe('HOLD_DISPUTE');

    const hardship = computeNextBestAction({
      status: 'RESTRUCTURE',
      channel: 'ASSISTED_RESTRUCTURE',
      riskScore: 60,
      priorityScore: 35,
      dpd: 48,
      overdueAmount: 25000,
      hardshipFlag: true,
      brokenPtpCount: 0,
      noContactCount: 0,
      latestSentiment: -0.6,
      language: 'hi',
    });
    expect(hardship.actionCode).toBe('CARE_RESTRUCTURE_OFFER');
  });
});

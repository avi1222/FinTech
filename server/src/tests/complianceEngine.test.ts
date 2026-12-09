import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../db/migrations.js';
import { evaluateCompliance } from '../services/complianceEngine.js';

describe('Compliance Engine ("Compliance as Code")', () => {
  const baseInput = {
    actionType: 'NUDGE_WHATSAPP' as const,
    caseStatus: 'OVERDUE',
    channel: 'DIGITAL',
    hardshipFlag: false,
    consents: { sms: true, whatsapp: true, email: true, call: true },
    istHour: 11,
    weeklyNudgeCount: 1,
    harshTone: false,
  };

  it('allows outreach inside RBI window with consent and under weekly cap', () => {
    const res = evaluateCompliance(baseInput, DEFAULT_CONFIG.compliance_config);
    expect(res.allowed).toBe(true);
    expect(res.ruleCode).toBe('ALL_CLEAR');
  });

  it('blocks outreach at 21:00 IST with RBI_QUIET_HOURS', () => {
    const res = evaluateCompliance({ ...baseInput, istHour: 21 }, DEFAULT_CONFIG.compliance_config);
    expect(res.allowed).toBe(false);
    expect(res.ruleCode).toBe('RBI_QUIET_HOURS');
  });

  it('blocks outreach at 06:00 IST with RBI_QUIET_HOURS', () => {
    const res = evaluateCompliance({ ...baseInput, istHour: 6 }, DEFAULT_CONFIG.compliance_config);
    expect(res.allowed).toBe(false);
    expect(res.ruleCode).toBe('RBI_QUIET_HOURS');
  });

  it('blocks outreach when weekly frequency cap (3) is reached', () => {
    const res = evaluateCompliance(
      { ...baseInput, weeklyNudgeCount: 3 },
      DEFAULT_CONFIG.compliance_config
    );
    expect(res.allowed).toBe(false);
    expect(res.ruleCode).toBe('FREQ_CAP_WEEKLY');
  });

  it('enforces stricter weekly cap (1) on ASSISTED_RESTRUCTURE / hardship cases', () => {
    const res = evaluateCompliance(
      { ...baseInput, channel: 'ASSISTED_RESTRUCTURE', hardshipFlag: true, weeklyNudgeCount: 1 },
      DEFAULT_CONFIG.compliance_config
    );
    expect(res.allowed).toBe(false);
    expect(res.ruleCode).toBe('FREQ_CAP_WEEKLY');
  });

  it('blocks outreach on DISPUTED cases with DISPUTE_HOLD', () => {
    const res = evaluateCompliance(
      { ...baseInput, caseStatus: 'DISPUTED' },
      DEFAULT_CONFIG.compliance_config
    );
    expect(res.allowed).toBe(false);
    expect(res.ruleCode).toBe('DISPUTE_HOLD');
  });

  it('blocks outreach when channel consent is missing', () => {
    const res = evaluateCompliance(
      { ...baseInput, consents: { ...baseInput.consents, whatsapp: false } },
      DEFAULT_CONFIG.compliance_config
    );
    expect(res.allowed).toBe(false);
    expect(res.ruleCode).toBe('CONSENT_REQUIRED');
  });
});

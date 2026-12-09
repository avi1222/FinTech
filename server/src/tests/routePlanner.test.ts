import { describe, expect, it } from 'vitest';
import { buildAgentDayRoute } from '../services/routePlannerService.js';
import type { CaseRow } from '../types/index.js';

function makeMockCase(overrides: Partial<CaseRow>): CaseRow {
  return {
    id: 'c-1',
    account_no_enc: 'e',
    account_last4: '1111',
    borrower_name: 'Test Borrower',
    phone_enc: 'e',
    phone_last4: '9999',
    address_enc: 'e',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    lat: 18.52,
    lng: 73.85,
    loan_type: 'Personal Loan',
    emi_amount: 8000,
    missed_emi_count: 2,
    overdue_amount: 16000,
    outstanding_amount: 40000,
    original_outstanding: 40000,
    dpd: 45,
    dpd_bucket: '31-60',
    is_default: 0,
    status: 'OVERDUE',
    language: 'mr',
    sms_consent: 1,
    whatsapp_consent: 1,
    email_consent: 1,
    call_consent: 1,
    dnd_flag: 0,
    risk_score: 70,
    priority_score: 72,
    statistical_prob: 0.45,
    risk_reasons_json: '[]',
    next_best_action_json: '{}',
    channel: 'FIELD',
    channel_reason: 'High risk',
    hardship_flag: 0,
    assigned_agent_id: 'agent-1',
    dispute_reason: null,
    dispute_owner_id: null,
    dispute_sla_due_at: null,
    broken_ptp_count: 0,
    no_contact_count: 0,
    payment_history_json: '[]',
    latest_sentiment: null,
    last_contact_at: null,
    anonymized_at: null,
    closed_at: null,
    updated_at: '2026-12-01T10:00:00Z',
    created_at: '2026-12-01T10:00:00Z',
    ...overrides,
  };
}

describe('Agent Day Route Planner ("Plan My Day")', () => {
  it('excludes PAID, DISPUTED, PAYMENT_PENDING, and Hardship cases and stays in RBI hours', () => {
    const cases: CaseRow[] = [
      makeMockCase({ id: 'eligible-1', lat: 18.52, lng: 73.85, priority_score: 88 }),
      makeMockCase({ id: 'eligible-2', lat: 18.53, lng: 73.86, priority_score: 65 }),
      makeMockCase({ id: 'excluded-paid', status: 'PAID', priority_score: 99 }),
      makeMockCase({ id: 'excluded-dispute', status: 'DISPUTED', priority_score: 99 }),
      makeMockCase({ id: 'excluded-hardship', hardship_flag: 1, channel: 'ASSISTED_RESTRUCTURE' }),
      makeMockCase({ id: 'excluded-pending', status: 'PAYMENT_PENDING' }),
    ];

    const plan = buildAgentDayRoute(cases, { maxStops: 10 });
    expect(plan.totalStops).toBe(2);
    expect(plan.stops.map((s) => s.caseId)).toEqual(['eligible-1', 'eligible-2']);
    expect(plan.totalDistanceKm).toBeGreaterThan(0);
    expect(plan.totalExpectedRecoveryInr).toBeGreaterThan(0);
    for (const stop of plan.stops) {
      const hour = Number(stop.etaIst.slice(0, 2));
      expect(hour).toBeGreaterThanOrEqual(8);
      expect(hour).toBeLessThan(19);
    }
  });
});

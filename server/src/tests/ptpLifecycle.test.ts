import { describe, expect, it } from 'vitest';
import { getDb } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runPromiseAndSlaSweep } from '../services/ptpService.js';

describe('Promise-to-Pay Lifecycle & Configurable Grace Days', () => {
  it('respects grace days, marks overdue promises BROKEN, and keeps PAID promises KEPT', () => {
    const db = getDb(':memory:');
    runMigrations(db);

    db.prepare(
      `INSERT INTO users (id, email, password_hash, name, role, state, city, region_states_json, pincodes_json, capacity, created_at)
       VALUES ('agent-1', 'a@test.in', 'hash', 'Agent One', 'AGENT', 'Maharashtra', 'Pune', '[]', '["411001"]', 80, '2026-11-01T10:00:00Z'),
              ('l2-mh-pune', 'l2@test.in', 'hash', 'L2 One', 'L2_MANAGER', 'Maharashtra', 'Pune', '["Maharashtra"]', '[]', 0, '2026-11-01T10:00:00Z')`
    ).run();

    const nowMs = Date.now();
    const dayStr = (offsetDays: number) => new Date(nowMs + offsetDays * 86400_000).toISOString().slice(0, 10);

    const insertCase = db.prepare(
      `INSERT INTO cases (id, account_no_enc, account_no_hash, account_last4, borrower_name, phone_enc, phone_last4, address_enc, city, state, pincode, lat, lng, loan_type, emi_amount, missed_emi_count, overdue_amount, outstanding_amount, original_outstanding, dpd, dpd_bucket, channel, status, assigned_agent_id, broken_ptp_count, updated_at, created_at)
       VALUES (?, 'enc', ?, '1111', ?, 'enc', '9999', 'enc', 'Pune', 'Maharashtra', '411001', 18.52, 73.85, 'PERSONAL_LOAN', 10000, 2, 20000, 50000, 50000, 45, '31-60', 'DIGITAL', ?, 'agent-1', ?, '2026-12-01T10:00:00Z', '2026-11-01T10:00:00Z')`
    );
    insertCase.run('case-grace', 'hash-grace', 'Borrower Grace', 'PROMISED', 0);
    insertCase.run('case-expired', 'hash-expired', 'Borrower Expired', 'PROMISED', 1); // brokenPtpThreshold is 2 -> escalates
    insertCase.run('case-paid', 'hash-paid', 'Borrower Paid', 'PAID', 0);

    const insertPromise = db.prepare(
      `INSERT INTO promises (id, case_id, agent_id, promised_amount, promised_date, status, created_at)
       VALUES (?, ?, 'agent-1', 15000, ?, 'ACTIVE', '2026-12-01T10:00:00Z')`
    );
    // Grace = 2 days => 1 day overdue stays ACTIVE; 5 days overdue becomes BROKEN & ESCALATED; PAID becomes KEPT
    insertPromise.run('ptp-grace', 'case-grace', dayStr(-1));
    insertPromise.run('ptp-expired', 'case-expired', dayStr(-5));
    insertPromise.run('ptp-paid', 'case-paid', dayStr(-6));

    const summary = runPromiseAndSlaSweep(db, 'test-runner');
    expect(summary.brokenPromisesMarked).toBe(1);
    expect(summary.casesEscalated).toBe(1);

    const graceRow = db.prepare('SELECT status FROM promises WHERE id = ?').get('ptp-grace') as { status: string };
    const expiredRow = db.prepare('SELECT status FROM promises WHERE id = ?').get('ptp-expired') as { status: string };
    const paidRow = db.prepare('SELECT status FROM promises WHERE id = ?').get('ptp-paid') as { status: string };
    const expiredCase = db.prepare('SELECT status, broken_ptp_count FROM cases WHERE id = ?').get('case-expired') as {
      status: string;
      broken_ptp_count: number;
    };

    expect(graceRow.status).toBe('ACTIVE');
    expect(expiredRow.status).toBe('BROKEN');
    expect(paidRow.status).toBe('KEPT');
    expect(expiredCase.status).toBe('ESCALATED');
    expect(expiredCase.broken_ptp_count).toBe(2);

    db.close();
  });
});

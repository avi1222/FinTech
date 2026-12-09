import { describe, expect, it } from 'vitest';
import { getDb } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { applyRebalancePlan, computeRebalancePlan } from '../services/allocationService.js';
import type { AuthUser } from '../types/index.js';

describe('Allocation Overload Detection & Cluster Auto-Balancing', () => {
  it('moves excess cases from overloaded agents to under-utilized city peers', () => {
    const db = getDb(':memory:');
    runMigrations(db);

    db.prepare(
      `INSERT INTO users (id, email, password_hash, name, role, state, city, region_states_json, pincodes_json, capacity, created_at)
       VALUES ('a-over', 'a1@test.in', 'h', 'Agent Overloaded', 'AGENT', 'Maharashtra', 'Pune', '[]', '["411001"]', 5, '2026-11-01T10:00:00Z'),
              ('a-free', 'a2@test.in', 'h', 'Agent Free', 'AGENT', 'Maharashtra', 'Pune', '[]', '["411002"]', 10, '2026-11-01T10:00:00Z')`
    ).run();

    const insCase = db.prepare(
      `INSERT INTO cases (id, account_no_enc, account_no_hash, account_last4, borrower_name, phone_enc, phone_last4, address_enc, city, state, pincode, lat, lng, loan_type, emi_amount, missed_emi_count, overdue_amount, outstanding_amount, original_outstanding, dpd, dpd_bucket, risk_score, priority_score, channel, status, assigned_agent_id, updated_at, created_at)
       VALUES (?, 'e', ?, '1234', ?, 'e', '5678', 'e', 'Pune', 'Maharashtra', ?, 18.52, 73.85, 'PERSONAL_LOAN', 5000, 1, 5000, 20000, 20000, 25, '0-30', 45, 50, 'DIGITAL', 'OVERDUE', ?, '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z')`
    );
    // 8 cases on capacity-5 agent (160%), 1 case on capacity-10 agent (10%) -> Pune total 9 <= 15 capacity
    for (let i = 1; i <= 8; i++) {
      insCase.run(`case-${i}`, `hash-${i}`, `Borrower ${i}`, i % 2 === 0 ? '411002' : '411001', 'a-over');
    }
    insCase.run('case-9', 'hash-9', 'Borrower 9', '411002', 'a-free');

    const execUser: AuthUser = {
      id: 'exec-1',
      email: 'exec@test.in',
      name: 'CRO',
      role: 'EXECUTIVE',
      state: null,
      city: null,
      regionStates: [],
      pincodes: [],
      capacity: 0,
      managerId: null,
    };

    const preview = computeRebalancePlan(db, execUser);
    expect(preview.before.find((a) => a.agentId === 'a-over')!.utilizationPct).toBe(160);
    expect(preview.totalMoves).toBeGreaterThanOrEqual(3);

    const afterOver = preview.after.find((a) => a.agentId === 'a-over')!;
    const afterFree = preview.after.find((a) => a.agentId === 'a-free')!;
    expect(afterOver.utilizationPct).toBeLessThanOrEqual(100);
    expect(afterFree.utilizationPct).toBeLessThanOrEqual(100);
    expect(preview.needsMoreAgentsCities.length).toBe(0);

    const applied = applyRebalancePlan(db, execUser, preview.moves);
    expect(applied).toBe(preview.totalMoves);

    const dbOverCount = (
      db.prepare("SELECT COUNT(*) as c FROM cases WHERE assigned_agent_id = 'a-over'").get() as { c: number }
    ).c;
    expect(dbOverCount).toBeLessThanOrEqual(5);

    db.close();
  });
});

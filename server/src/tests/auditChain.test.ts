import { describe, expect, it } from 'vitest';
import { getDb } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { logAudit, verifyAuditChain } from '../services/auditService.js';

describe('Tamper-Evident Audit Hash Chain', () => {
  it('verifies an intact chain and catches silent payload modification', () => {
    const db = getDb(':memory:');
    runMigrations(db);

    logAudit(db, {
      actorId: 'exec-1',
      actorRole: 'EXECUTIVE',
      action: 'RULE_CREATE',
      entityType: 'config',
      entityId: 'default_rule',
      after: { minDpd: 31 },
    });
    const second = logAudit(db, {
      actorId: 'agent-1',
      actorRole: 'AGENT',
      action: 'PII_UNMASKED',
      entityType: 'case',
      entityId: 'case-0001',
      after: { reason: 'Field call' },
    });
    logAudit(db, {
      actorId: 'exec-1',
      actorRole: 'EXECUTIVE',
      action: 'REBALANCE',
      entityType: 'allocation',
      entityId: 'batch-1',
      after: { moved: 12 },
    });

    const clean = verifyAuditChain(db);
    expect(clean.valid).toBe(true);
    expect(clean.totalChecked).toBe(3);

    // Silently tamper with row #2 without updating hashes
    db.prepare('UPDATE audit_logs SET after_json = ? WHERE id = ?').run(
      JSON.stringify({ reason: 'TAMPERED' }),
      second.id
    );

    const broken = verifyAuditChain(db);
    expect(broken.valid).toBe(false);
    expect(broken.firstTamperedSeq).toBe(2);
    expect(broken.firstTamperedId).toBe(second.id);

    db.close();
  });

  it('verifies 20,000 chained audit entries in under 3,000 ms', () => {
    const db = getDb(':memory:');
    runMigrations(db);

    const tx = db.transaction(() => {
      for (let i = 0; i < 20000; i++) {
        logAudit(db, {
          actorId: 'exec-1',
          actorRole: 'EXECUTIVE',
          action: i % 3 === 0 ? 'CASE_SCORED' : i % 3 === 1 ? 'NUDGE_SENT' : 'PAYMENT_CAPTURED',
          entityType: 'case',
          entityId: `case-${i % 3000}`,
          after: { seq: i + 1 },
        });
      }
    });
    tx();

    const result = verifyAuditChain(db);
    expect(result.valid).toBe(true);
    expect(result.totalChecked).toBe(20000);
    expect(result.durationMs).toBeLessThan(3000);

    db.close();
  });
});

import crypto from 'crypto';
import type Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';

export const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

export interface AuditLogInput {
  actorId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  ipAddress?: string;
  userAgent?: string;
  createdAt?: string;
}

export interface AuditRow {
  id: string;
  seq_no: number;
  created_at: string;
  actor_id: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  before_json: string | null;
  after_json: string | null;
  ip_address: string | null;
  user_agent: string | null;
  prev_hash: string;
  entry_hash: string;
}

export function computeEntryHash(row: Omit<AuditRow, 'entry_hash'>): string {
  const payload = [
    String(row.seq_no),
    row.id,
    row.created_at,
    row.actor_id,
    row.actor_role,
    row.action,
    row.entity_type,
    row.entity_id,
    row.before_json ?? '',
    row.after_json ?? '',
    row.ip_address ?? '',
    row.user_agent ?? '',
    row.prev_hash,
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function logAudit(db: Database.Database, input: AuditLogInput): AuditRow {
  const write = db.transaction(() => {
    const last = db
      .prepare('SELECT seq_no, entry_hash FROM audit_logs ORDER BY seq_no DESC LIMIT 1')
      .get() as { seq_no: number; entry_hash: string } | undefined;

    const seq_no = last ? last.seq_no + 1 : 1;
    const prev_hash = last ? last.entry_hash : GENESIS_HASH;
    const id = uuidv4();
    const created_at = input.createdAt || new Date().toISOString();
    const before_json = input.before !== undefined ? JSON.stringify(input.before) : null;
    const after_json = input.after !== undefined ? JSON.stringify(input.after) : null;
    const ip_address = input.ipAddress ?? null;
    const user_agent = input.userAgent ?? null;

    const baseRow = {
      id,
      seq_no,
      created_at,
      actor_id: input.actorId,
      actor_role: input.actorRole,
      action: input.action,
      entity_type: input.entityType,
      entity_id: input.entityId,
      before_json,
      after_json,
      ip_address,
      user_agent,
      prev_hash,
    };
    const entry_hash = computeEntryHash(baseRow);

    db.prepare(`
      INSERT INTO audit_logs (
        id, seq_no, created_at, actor_id, actor_role, action, entity_type, entity_id,
        before_json, after_json, ip_address, user_agent, prev_hash, entry_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      seq_no,
      created_at,
      input.actorId,
      input.actorRole,
      input.action,
      input.entityType,
      input.entityId,
      before_json,
      after_json,
      ip_address,
      user_agent,
      prev_hash,
      entry_hash
    );

    return { ...baseRow, entry_hash };
  });

  return write();
}

export interface AuditVerifyResult {
  valid: boolean;
  totalChecked: number;
  durationMs: number;
  firstTamperedSeq: number | null;
  firstTamperedId: string | null;
  reason: string | null;
  expectedHash: string | null;
  actualHash: string | null;
}

export function verifyAuditChain(db: Database.Database): AuditVerifyResult {
  const start = performance.now();
  const stmt = db.prepare('SELECT * FROM audit_logs ORDER BY seq_no ASC');

  let expectedPrev = GENESIS_HASH;
  let checked = 0;
  for (const row of stmt.iterate() as IterableIterator<AuditRow>) {
    checked++;
    if (row.prev_hash !== expectedPrev) {
      return {
        valid: false,
        totalChecked: checked,
        durationMs: Math.max(1, Math.round(performance.now() - start)),
        firstTamperedSeq: row.seq_no,
        firstTamperedId: row.id,
        reason: 'Broken prev_hash link in chain',
        expectedHash: expectedPrev,
        actualHash: row.prev_hash,
      };
    }
    const recomputed = computeEntryHash({
      id: row.id,
      seq_no: row.seq_no,
      created_at: row.created_at,
      actor_id: row.actor_id,
      actor_role: row.actor_role,
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      before_json: row.before_json,
      after_json: row.after_json,
      ip_address: row.ip_address,
      user_agent: row.user_agent,
      prev_hash: row.prev_hash,
    });
    if (recomputed !== row.entry_hash) {
      return {
        valid: false,
        totalChecked: checked,
        durationMs: Math.max(1, Math.round(performance.now() - start)),
        firstTamperedSeq: row.seq_no,
        firstTamperedId: row.id,
        reason: 'Payload hash mismatch (row modified after append)',
        expectedHash: recomputed,
        actualHash: row.entry_hash,
      };
    }
    expectedPrev = row.entry_hash;
  }

  return {
    valid: true,
    totalChecked: checked,
    durationMs: Math.max(1, Math.round(performance.now() - start)),
    firstTamperedSeq: null,
    firstTamperedId: null,
    reason: null,
    expectedHash: null,
    actualHash: null,
  };
}

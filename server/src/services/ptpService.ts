import type Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import { getConfigValue } from '../db/migrations.js';
import { recalculateCaseScoreAndChannel } from '../routes/settings.js';
import type { CaseRow, EscalationConfig } from '../types/index.js';
import { logAudit } from './auditService.js';
import { getSimulatedDateStr, getSimulatedNow } from './clockService.js';
import { assertCaseTransition } from './paymentStateMachine.js';
import { broadcastEvent } from './sseService.js';

export interface SweepSummary {
  simulatedDate: string;
  brokenPromisesMarked: number;
  casesEscalated: number;
  disputeSlaBreaches: number;
  details: Array<{ caseId: string; borrowerName: string; action: string }>;
}

/**
 * Scheduler sweep (also invoked immediately whenever Time Machine advances the simulated clock):
 * - Marks overdue ACTIVE promises as BROKEN
 * - Proposes next action
 * - Escalates to L2 Manager when broken_ptp_count >= configured threshold
 * - Flags DISPUTED cases past SLA deadline
 */
export function runPromiseAndSlaSweep(db: Database.Database, actorId = 'scheduler'): SweepSummary {
  const escCfg = getConfigValue<EscalationConfig>(db, 'escalation_config');
  const graceDays = Math.max(0, Number(escCfg.promiseGraceDays ?? 2));
  const simNow = getSimulatedNow(db);
  const simDateStr = getSimulatedDateStr(db);
  const cutoffDate = new Date(simNow.getTime() - graceDays * 86400_000).toISOString().slice(0, 10);
  const simIso = simNow.toISOString();

  const overduePromises = db
    .prepare(
      `SELECT p.*, c.borrower_name, c.broken_ptp_count, c.assigned_agent_id, c.status as case_status
       FROM promises p
       JOIN cases c ON c.id = p.case_id
       WHERE p.status = 'ACTIVE' AND p.promised_date < ?`
    )
    .all(cutoffDate) as Array<{
    id: string;
    case_id: string;
    agent_id: string;
    promised_amount: number;
    promised_date: string;
    borrower_name: string;
    broken_ptp_count: number;
    assigned_agent_id: string | null;
    case_status: string;
  }>;

  let brokenPromisesMarked = 0;
  let casesEscalated = 0;
  const details: Array<{ caseId: string; borrowerName: string; action: string }> = [];
  const affectedCaseIds = new Set<string>();

  const tx = db.transaction(() => {
    for (const p of overduePromises) {
      if (p.case_status === 'PAID') {
        db.prepare("UPDATE promises SET status = 'KEPT', resolved_at = ? WHERE id = ?").run(
          simIso,
          p.id
        );
        continue;
      }

      const newBrokenCount = p.broken_ptp_count + 1;
      const shouldEscalate = newBrokenCount >= escCfg.brokenPtpThreshold;
      let managerId: string | null = null;
      if (shouldEscalate && p.assigned_agent_id) {
        const mgr = db
          .prepare('SELECT manager_id FROM users WHERE id = ?')
          .get(p.assigned_agent_id) as { manager_id: string | null } | undefined;
        managerId = mgr?.manager_id || 'l2-mh-pune';
      }

      const nextAction = shouldEscalate
        ? 'Escalated to L2 Manager — assign field visit & senior follow-up'
        : 'Send soft reminder nudge & schedule 24h callback';

      db.prepare(
        `UPDATE promises
         SET status = 'BROKEN', proposed_next_action = ?, escalated_to = ?, resolved_at = ?
         WHERE id = ?`
      ).run(nextAction, managerId, simIso, p.id);

      const nextStatus =
        shouldEscalate && p.case_status !== 'DISPUTED'
          ? 'ESCALATED'
          : p.case_status === 'PROMISED'
            ? 'OVERDUE'
            : p.case_status;

      if (nextStatus !== p.case_status) {
        assertCaseTransition(p.case_status as CaseRow['status'], nextStatus as CaseRow['status'], {
          source: 'SCHEDULER',
        });
      }

      db.prepare(
        `UPDATE cases
         SET broken_ptp_count = ?, status = ?, updated_at = ?
         WHERE id = ?`
      ).run(newBrokenCount, nextStatus, simIso, p.case_id);

      db.prepare(
        `INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uuidv4(),
        p.case_id,
        shouldEscalate ? 'CASE_ESCALATED' : 'PROMISE_BROKEN',
        actorId,
        shouldEscalate
          ? `Broken promise (${p.promised_date}) #${newBrokenCount} -> Auto-escalated to ${managerId}. Next: ${nextAction}`
          : `Promise due ${p.promised_date} missed. Proposed: ${nextAction}`,
        JSON.stringify({ promiseId: p.id, brokenCount: newBrokenCount, escalatedTo: managerId }),
        simIso
      );

      brokenPromisesMarked++;
      if (shouldEscalate) casesEscalated++;
      affectedCaseIds.add(p.case_id);
      if (details.length < 25) {
        details.push({
          caseId: p.case_id,
          borrowerName: p.borrower_name,
          action: shouldEscalate ? `Broken PTP #${newBrokenCount} -> ESCALATED` : 'Promise marked BROKEN',
        });
      }
    }
  });
  tx();

  for (const cid of affectedCaseIds) {
    recalculateCaseScoreAndChannel(cid);
  }

  // Check Dispute SLA breaches
  const disputeBreaches = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM cases
       WHERE status = 'DISPUTED' AND dispute_sla_due_at IS NOT NULL AND dispute_sla_due_at < ?`
    )
    .get(simIso) as { cnt: number };

  if (brokenPromisesMarked > 0) {
    logAudit(db, {
      actorId,
      actorRole: actorId === 'scheduler' ? 'SYSTEM' : 'EXECUTIVE',
      action: 'PTP_ESCALATION_SWEEP',
      entityType: 'scheduler',
      entityId: simDateStr,
      after: {
        simulatedDate: simDateStr,
        brokenPromisesMarked,
        casesEscalated,
        disputeSlaBreaches: disputeBreaches.cnt,
      },
    });
    broadcastEvent('ptp_sweep_completed', { brokenPromisesMarked, casesEscalated });
  }

  return {
    simulatedDate: simDateStr,
    brokenPromisesMarked,
    casesEscalated,
    disputeSlaBreaches: disputeBreaches.cnt,
    details,
  };
}

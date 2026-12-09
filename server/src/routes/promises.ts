import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { assertCaseInScope, authenticate, type AuthedRequest } from '../middleware/auth.js';
import { withIdempotency } from '../middleware/idempotency.js';
import { logAudit } from '../services/auditService.js';
import { assertCaseTransition } from '../services/paymentStateMachine.js';
import { broadcastEvent } from '../services/sseService.js';
import type { CaseRow } from '../types/index.js';
import { recalculateCaseScoreAndChannel } from './settings.js';

const router = Router();

const promiseSchema = z.object({
  promisedAmount: z.coerce.number().positive(),
  promisedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

router.post('/cases/:id/promises', authenticate, withIdempotency, (req: AuthedRequest, res) => {
  const parsed = promiseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const db = getDb();
  const caseId = String(req.params.id);
  if (!assertCaseInScope(db, req, res, caseId)) return;

  const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId) as CaseRow;
  if (caseRow.status === 'PAID') {
    res.status(422).json({ error: 'Cannot create a promise on a PAID case' });
    return;
  }
  if (caseRow.status === 'DISPUTED') {
    res.status(422).json({ error: 'Case is on DISPUTE_HOLD' });
    return;
  }

  assertCaseTransition(caseRow.status, 'PROMISED', { source: 'USER_ACTION' });

  const promiseId = uuidv4();
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO promises (id, case_id, agent_id, promised_amount, promised_date, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)`
  ).run(
    promiseId,
    caseId,
    req.user!.id,
    parsed.data.promisedAmount,
    parsed.data.promisedDate,
    nowIso
  );

  db.prepare("UPDATE cases SET status = 'PROMISED', updated_at = ? WHERE id = ?").run(
    nowIso,
    caseId
  );

  db.prepare(
    `INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
     VALUES (?, ?, 'PROMISE_CREATED', ?, ?, ?, ?)`
  ).run(
    uuidv4(),
    caseId,
    req.user!.id,
    `Promise to Pay ₹${parsed.data.promisedAmount.toLocaleString('en-IN')} by ${parsed.data.promisedDate}`,
    JSON.stringify({ promiseId, ...parsed.data }),
    nowIso
  );

  recalculateCaseScoreAndChannel(caseId);

  logAudit(db, {
    actorId: req.user!.id,
    actorRole: req.user!.role,
    action: 'PROMISE_CREATED',
    entityType: 'promise',
    entityId: promiseId,
    after: { caseId, ...parsed.data },
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || undefined,
  });

  broadcastEvent('case_updated', { caseId, status: 'PROMISED' });
  res.status(201).json({
    ok: true,
    promise: {
      id: promiseId,
      case_id: caseId,
      promised_amount: parsed.data.promisedAmount,
      promised_date: parsed.data.promisedDate,
      status: 'ACTIVE',
      created_at: nowIso,
    },
  });
});

export default router;

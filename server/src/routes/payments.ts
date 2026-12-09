import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { paymentGateway } from '../adapters/paymentGateway.js';
import { getDb } from '../db/connection.js';
import { getConfigValue } from '../db/migrations.js';
import {
  assertCaseInScope,
  authenticate,
  buildCaseScopeSql,
  requireRole,
  type AuthedRequest,
} from '../middleware/auth.js';
import { withIdempotency } from '../middleware/idempotency.js';
import { logAudit } from '../services/auditService.js';
import { getSimulatedDateStr } from '../services/clockService.js';
import { createShortLink, resolvePublicBaseUrl } from '../services/linkService.js';
import { assertCaseTransition } from '../services/paymentStateMachine.js';
import { computeOverdueAmount } from '../services/scoringService.js';
import { broadcastEvent } from '../services/sseService.js';
import type { CaseRow, EscalationConfig } from '../types/index.js';
import { recalculateCaseScoreAndChannel } from './settings.js';

const router = Router();

interface WebhookPayload {
  event_id: string;
  event: 'payment.captured' | 'payment.failed';
  order_id: string;
  case_id: string;
  amount: number;
  utr?: string;
  failure_reason?: string;
}

/**
 * Shared HMAC-verified webhook processor used by both external webhook endpoint
 * and internal mock gateway checkout completion.
 */
export function processVerifiedWebhook(
  rawBody: string,
  signature: string,
  ipAddress?: string,
  userAgent?: string
): {
  statusCode: number;
  body: Record<string, unknown>;
} {
  const db = getDb();
  const isValidSig = paymentGateway.verifyWebhookSignature(rawBody, signature);
  if (!isValidSig) {
    logAudit(db, {
      actorId: 'webhook-gateway',
      actorRole: 'SYSTEM',
      action: 'WEBHOOK_SIGNATURE_REJECTED',
      entityType: 'webhook',
      entityId: 'invalid-sig',
      after: { reason: 'HMAC signature mismatch' },
      ipAddress,
      userAgent,
    });
    return { statusCode: 401, body: { error: 'Invalid HMAC webhook signature' } };
  }

  let payload: WebhookPayload;
  try {
    payload = JSON.parse(rawBody) as WebhookPayload;
  } catch {
    return { statusCode: 400, body: { error: 'Invalid JSON webhook payload' } };
  }

  if (!payload.event_id || !payload.order_id) {
    return { statusCode: 400, body: { error: 'event_id and order_id are required' } };
  }

  // Idempotency check on webhook event_id
  const existingEvent = db
    .prepare('SELECT id, processed_at FROM webhook_events WHERE event_id = ?')
    .get(payload.event_id) as { id: string; processed_at: string } | undefined;

  if (existingEvent) {
    return {
      statusCode: 200,
      body: {
        ok: true,
        duplicate: true,
        status: 'duplicate_ignored',
        eventId: payload.event_id,
        originallyProcessedAt: existingEvent.processed_at,
      },
    };
  }

  const attempt = db
    .prepare('SELECT * FROM payment_attempts WHERE gateway_order_id = ?')
    .get(payload.order_id) as
    | {
        id: string;
        case_id: string;
        agent_id: string | null;
        amount: number;
        channel: string;
        status: string;
      }
    | undefined;

  if (!attempt) {
    return { statusCode: 404, body: { error: `Order ${payload.order_id} not found` } };
  }

  const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(attempt.case_id) as CaseRow;
  const nowIso = new Date().toISOString();

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO webhook_events (id, event_id, event_type, payload_json, signature, verified, processed_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    ).run(uuidv4(), payload.event_id, payload.event, rawBody, signature, nowIso);

    if (payload.event === 'payment.captured') {
      const receiptNo = `RCPT-${new Date().getFullYear()}-${String(
        Math.floor(10000 + Math.random() * 89999)
      )}`;
      const utr = payload.utr || `UTR${Math.floor(100000000 + Math.random() * 899999999)}`;

      db.prepare(
        `UPDATE payment_attempts
         SET status = 'CAPTURED', receipt_no = ?, utr = ?, updated_at = ?
         WHERE id = ?`
      ).run(receiptNo, utr, nowIso, attempt.id);

      const newOutstanding = Math.max(0, caseRow.outstanding_amount - attempt.amount);
      const newOverdue = Math.max(0, caseRow.overdue_amount - attempt.amount);
      const settlesFull = newOutstanding <= 0;

      if (settlesFull && caseRow.status !== 'PAID') {
        assertCaseTransition(caseRow.status, 'PAID', {
          source: 'VERIFIED_WEBHOOK',
          hmacVerified: true,
        });
      } else if (!settlesFull && caseRow.status === 'PAYMENT_PENDING') {
        assertCaseTransition('PAYMENT_PENDING', 'OVERDUE', {
          source: 'VERIFIED_WEBHOOK',
          hmacVerified: true,
        });
      }

      const nextStatus = settlesFull ? 'PAID' : caseRow.status === 'PAYMENT_PENDING' ? 'OVERDUE' : caseRow.status;
      const finalOutstanding = settlesFull ? 0 : newOutstanding;
      const finalOverdue = settlesFull ? 0 : newOverdue;
      const paidEmis = caseRow.emi_amount > 0 ? Math.floor(attempt.amount / caseRow.emi_amount) : 0;
      const nextMissed = finalOverdue <= 0 ? 0 : Math.max(0, caseRow.missed_emi_count - paidEmis);

      db.prepare(
        `UPDATE cases
         SET status = ?, outstanding_amount = ?, overdue_amount = ?, missed_emi_count = ?, closed_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        nextStatus,
        finalOutstanding,
        finalOverdue,
        nextMissed,
        nextStatus === 'PAID' ? nowIso : null,
        nowIso,
        caseRow.id
      );

      // Resolve ACTIVE promises using configured grace days + promised_amount check
      const escCfg = getConfigValue<EscalationConfig>(db, 'escalation_config');
      const graceDays = Math.max(0, Number(escCfg.promiseGraceDays ?? 2));
      const simDateStr = getSimulatedDateStr(db);
      const activePromises = db
        .prepare("SELECT id, promised_amount, promised_date FROM promises WHERE case_id = ? AND status = 'ACTIVE'")
        .all(caseRow.id) as Array<{ id: string; promised_amount: number; promised_date: string }>;

      for (const pr of activePromises) {
        const duePlusGrace = new Date(`${pr.promised_date}T00:00:00.000Z`);
        duePlusGrace.setUTCDate(duePlusGrace.getUTCDate() + graceDays);
        const deadlineStr = duePlusGrace.toISOString().slice(0, 10);
        const amountMet = attempt.amount >= pr.promised_amount || settlesFull;
        if (amountMet && simDateStr <= deadlineStr) {
          db.prepare("UPDATE promises SET status = 'KEPT', resolved_at = ? WHERE id = ?").run(
            nowIso,
            pr.id
          );
        } else if (simDateStr > deadlineStr) {
          db.prepare("UPDATE promises SET status = 'BROKEN', resolved_at = ? WHERE id = ?").run(
            nowIso,
            pr.id
          );
        }
      }

      db.prepare(
        `INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
         VALUES (?, ?, 'PAYMENT_CAPTURED', ?, ?, ?, ?)`
      ).run(
        uuidv4(),
        caseRow.id,
        attempt.agent_id,
        `Verified gateway payment of ₹${attempt.amount.toLocaleString('en-IN')} (${receiptNo}, UTR ${utr}) — Case ${nextStatus}`,
        JSON.stringify({ eventId: payload.event_id, receiptNo, utr, orderId: payload.order_id }),
        nowIso
      );

      logAudit(db, {
        actorId: 'webhook-gateway',
        actorRole: 'SYSTEM',
        action: 'PAYMENT_WEBHOOK_CAPTURED',
        entityType: 'case',
        entityId: caseRow.id,
        before: { status: caseRow.status, outstanding: caseRow.outstanding_amount },
        after: { status: nextStatus, outstanding: finalOutstanding, receiptNo, utr, eventId: payload.event_id },
        ipAddress,
        userAgent,
      });

      return { ok: true, status: nextStatus, receiptNo, utr, eventId: payload.event_id };
    } else {
      // payment.failed -> revert PAYMENT_PENDING back to OVERDUE
      db.prepare("UPDATE payment_attempts SET status = 'FAILED', updated_at = ? WHERE id = ?").run(
        nowIso,
        attempt.id
      );
      if (caseRow.status === 'PAYMENT_PENDING') {
        assertCaseTransition('PAYMENT_PENDING', 'OVERDUE', { source: 'VERIFIED_WEBHOOK' });
        db.prepare("UPDATE cases SET status = 'OVERDUE', updated_at = ? WHERE id = ?").run(
          nowIso,
          caseRow.id
        );
      }

      db.prepare(
        `INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
         VALUES (?, ?, 'PAYMENT_FAILED', ?, ?, ?, ?)`
      ).run(
        uuidv4(),
        caseRow.id,
        attempt.agent_id,
        `Gateway payment failed (${payload.failure_reason || 'UPI declined'}) — reverted to OVERDUE`,
        JSON.stringify({ eventId: payload.event_id, orderId: payload.order_id }),
        nowIso
      );

      logAudit(db, {
        actorId: 'webhook-gateway',
        actorRole: 'SYSTEM',
        action: 'PAYMENT_WEBHOOK_FAILED',
        entityType: 'case',
        entityId: caseRow.id,
        before: { status: caseRow.status },
        after: { status: 'OVERDUE', eventId: payload.event_id },
        ipAddress,
        userAgent,
      });

      return { ok: true, status: 'FAILED', eventId: payload.event_id };
    }
  });

  const outcome = tx();
  recalculateCaseScoreAndChannel(caseRow.id);
  broadcastEvent('payment_webhook', { caseId: caseRow.id, ...outcome });
  return { statusCode: 200, body: outcome };
}

const initiateSchema = z.object({
  amount: z.coerce.number().positive(),
  channel: z.enum(['AGENT_SPOT', 'DIGITAL_UPI', 'CARD']).default('AGENT_SPOT'),
});

router.post(
  '/cases/:id/payments/initiate',
  authenticate,
  withIdempotency,
  (req: AuthedRequest, res) => {
    const parsed = initiateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const db = getDb();
    const caseId = String(req.params.id);
    if (!assertCaseInScope(db, req, res, caseId)) return;

    const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId) as CaseRow;
    if (caseRow.status === 'PAID') {
      res.status(422).json({ error: 'Case is already PAID' });
      return;
    }
    if (caseRow.status === 'DISPUTED') {
      res.status(422).json({ error: 'Case is under DISPUTE_HOLD; resolve dispute before collecting' });
      return;
    }

    assertCaseTransition(caseRow.status, 'PAYMENT_PENDING', { source: 'USER_ACTION' });

    const order = paymentGateway.createOrder({
      caseId,
      amount: parsed.data.amount,
      borrowerName: caseRow.borrower_name,
      accountLast4: caseRow.account_last4,
    });

    const attemptId = uuidv4();
    const idemKey = req.get('X-Idempotency-Key') || `pay-${attemptId}`;
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO payment_attempts (
        id, case_id, agent_id, amount, channel, gateway_order_id, payment_token, idempotency_key, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`
    ).run(
      attemptId,
      caseId,
      req.user!.id,
      parsed.data.amount,
      parsed.data.channel,
      order.orderId,
      order.token,
      idemKey,
      nowIso,
      nowIso
    );

    db.prepare("UPDATE cases SET status = 'PAYMENT_PENDING', updated_at = ? WHERE id = ?").run(
      nowIso,
      caseId
    );

    db.prepare(
      `INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
       VALUES (?, ?, 'PAYMENT_INITIATED', ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      caseId,
      req.user!.id,
      `Payment initiated (${parsed.data.channel}) for ₹${parsed.data.amount.toLocaleString(
        'en-IN'
      )} — awaiting signed gateway webhook confirmation`,
      JSON.stringify({ orderId: order.orderId, amount: parsed.data.amount }),
      nowIso
    );

    logAudit(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PAYMENT_INITIATED',
      entityType: 'payment_attempt',
      entityId: attemptId,
      before: { status: caseRow.status },
      after: { status: 'PAYMENT_PENDING', orderId: order.orderId, amount: parsed.data.amount },
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });

    const shortCode = createShortLink(db, { paymentToken: order.token, caseId });
    const attempt = db.prepare('SELECT * FROM payment_attempts WHERE id = ?').get(attemptId);
    res.status(201).json({
      ok: true,
      attempt,
      shortCode,
      checkoutUrl: `${resolvePublicBaseUrl(req)}/p/${shortCode}`,
    });
  }
);

// Resolve short link /p/:code -> payment_token + caseId
router.get('/portal/resolve/:code', (req, res) => {
  const db = getDb();
  const row = db
    .prepare('SELECT code, payment_token, case_id, expires_at FROM short_links WHERE code = ?')
    .get(String(req.params.code)) as
    | { code: string; payment_token: string; case_id: string; expires_at: string }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Payment short link not found or expired' });
    return;
  }
  res.json(row);
});

// Public mock Razorpay checkout inspection
router.get('/gateway/checkout/:token', (req, res) => {
  const token = String(req.params.token);
  const verified = paymentGateway.verifyToken(token);
  if (!verified) {
    res.status(400).json({ error: 'Invalid or expired payment checkout link' });
    return;
  }

  const db = getDb();
  const attempt = db
    .prepare('SELECT * FROM payment_attempts WHERE gateway_order_id = ?')
    .get(verified.orderId) as Record<string, unknown> | undefined;
  const c = db
    .prepare('SELECT id, borrower_name, account_last4, city, state, emi_amount, missed_emi_count, overdue_amount, outstanding_amount, status FROM cases WHERE id = ?')
    .get(verified.caseId) as (Record<string, unknown> & { emi_amount: number; missed_emi_count: number; overdue_amount: number; outstanding_amount: number }) | undefined;

  if (!attempt || !c) {
    res.status(404).json({ error: 'Payment order not found' });
    return;
  }

  const overdueNow =
    Number(c.overdue_amount) > 0
      ? Number(c.overdue_amount)
      : computeOverdueAmount(c.emi_amount, c.missed_emi_count, c.outstanding_amount);

  res.json({
    order: attempt,
    borrower: {
      borrowerName: c.borrower_name,
      accountLast4: c.account_last4,
      city: c.city,
      state: c.state,
      overdueAmount: overdueNow,
      outstandingAmount: c.outstanding_amount,
      caseStatus: c.status,
    },
  });
});

// Public mock checkout completion -> triggers real HMAC-signed webhook
router.post('/gateway/checkout/:token/complete', (req, res) => {
  const token = String(req.params.token);
  const verified = paymentGateway.verifyToken(token);
  if (!verified) {
    res.status(400).json({ error: 'Invalid or expired checkout token' });
    return;
  }

  const outcome = req.body?.outcome === 'FAIL' ? 'payment.failed' : 'payment.captured';
  const envelope = paymentGateway.signWebhookPayload({
    event: outcome,
    order_id: verified.orderId,
    case_id: verified.caseId,
    amount: verified.amount,
    utr: `UTR${Math.floor(100000000 + Math.random() * 899999999)}`,
    failure_reason: outcome === 'payment.failed' ? 'Borrower cancelled UPI collect request' : undefined,
  });

  const result = processVerifiedWebhook(
    envelope.rawBody,
    envelope.signature,
    req.ip,
    req.get('user-agent') || 'MockRazorpayCheckout'
  );
  res.status(result.statusCode).json({
    ...result.body,
    webhookEventId: envelope.eventId,
    signatureUsed: envelope.signature,
  });
});

// External signed gateway webhook endpoint
router.post('/webhooks/payment', (req: AuthedRequest, res) => {
  const signature = req.get('X-Gateway-Signature') || '';
  const rawBody = req.rawBody || JSON.stringify(req.body || {});
  const result = processVerifiedWebhook(
    rawBody,
    signature,
    req.ip,
    req.get('user-agent') || 'ExternalWebhook'
  );
  res.status(result.statusCode).json(result.body);
});

// List recent payment attempts & webhook events for Webhook Simulator UI
router.get(
  '/payments/recent',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const scope = buildCaseScopeSql(req.user!, 'c');
    const attempts = db
      .prepare(
        `SELECT pa.*, c.borrower_name, c.status as case_status
         FROM payment_attempts pa
         JOIN cases c ON c.id = pa.case_id
         WHERE (${scope.sql})
         ORDER BY pa.updated_at DESC
         LIMIT 25`
      )
      .all(...scope.params);
    const webhooks =
      req.user!.role === 'EXECUTIVE'
        ? db
            .prepare(
              'SELECT id, event_id, event_type, verified, processed_at, payload_json FROM webhook_events ORDER BY processed_at DESC LIMIT 20'
            )
            .all()
        : db
            .prepare(
              `SELECT w.id, w.event_id, w.event_type, w.verified, w.processed_at, w.payload_json
               FROM webhook_events w
               WHERE json_extract(w.payload_json, '$.case_id') IN (SELECT c.id FROM cases c WHERE ${scope.sql})
               ORDER BY w.processed_at DESC LIMIT 20`
            )
            .all(...scope.params);
    res.json({ attempts, webhooks });
  }
);

// Dev/Demo Webhook Simulator endpoint
router.post(
  '/payments/webhook-simulator',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const mode = String(req.body?.mode || 'SUCCESS'); // SUCCESS | FAILURE | DUPLICATE_LAST | INVALID_SIG

    if (mode === 'DUPLICATE_LAST') {
      const last = db
        .prepare('SELECT event_id, payload_json, signature FROM webhook_events ORDER BY processed_at DESC LIMIT 1')
        .get() as { event_id: string; payload_json: string; signature: string } | undefined;
      if (!last) {
        res.status(404).json({ error: 'No previous webhook event found to replay' });
        return;
      }
      const out = processVerifiedWebhook(last.payload_json, last.signature, req.ip, 'WebhookSimulator');
      res.status(out.statusCode).json(out.body);
      return;
    }

    const orderId = String(req.body?.orderId || '');
    const attempt = (
      orderId
        ? db.prepare('SELECT * FROM payment_attempts WHERE gateway_order_id = ?').get(orderId)
        : db.prepare("SELECT * FROM payment_attempts WHERE status = 'PENDING' ORDER BY created_at DESC LIMIT 1").get()
    ) as { case_id: string; amount: number; gateway_order_id: string } | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'No PENDING payment order found. Initiate a payment on a case first.' });
      return;
    }

    const envelope = paymentGateway.signWebhookPayload({
      event: mode === 'FAILURE' ? 'payment.failed' : 'payment.captured',
      order_id: attempt.gateway_order_id,
      case_id: attempt.case_id,
      amount: attempt.amount,
      failure_reason: mode === 'FAILURE' ? 'Simulated bank switch timeout' : undefined,
    });

    const sig = mode === 'INVALID_SIG' ? 'tampered-bad-hmac-signature' : envelope.signature;
    const out = processVerifiedWebhook(envelope.rawBody, sig, req.ip, 'WebhookSimulator');
    res.status(out.statusCode).json({ ...out.body, simulatedMode: mode, eventId: envelope.eventId });
  }
);

export default router;

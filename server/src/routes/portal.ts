import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { paymentGateway } from '../adapters/paymentGateway.js';
import { getDb } from '../db/connection.js';
import { getConfigValue } from '../db/migrations.js';
import { logAudit } from '../services/auditService.js';
import { maskAccountNo } from '../services/cryptoService.js';
import { assertCaseTransition } from '../services/paymentStateMachine.js';
import { computeOverdueAmount } from '../services/scoringService.js';
import { broadcastEvent } from '../services/sseService.js';
import type { CaseRow, EscalationConfig } from '../types/index.js';
import { processVerifiedWebhook } from './payments.js';
import { recalculateCaseScoreAndChannel } from './settings.js';

const router = Router();

function resolvePortalContext(codeOrToken: string) {
  const db = getDb();
  let paymentToken = codeOrToken;
  let shortCode: string | null = null;
  let caseId: string | null = null;

  const shortRow = db
    .prepare('SELECT code, payment_token, case_id, expires_at FROM short_links WHERE code = ?')
    .get(codeOrToken) as
    | { code: string; payment_token: string; case_id: string; expires_at: string }
    | undefined;

  if (shortRow) {
    shortCode = shortRow.code;
    paymentToken = shortRow.payment_token;
    caseId = shortRow.case_id;
  }

  const verified = paymentGateway.verifyToken(paymentToken);
  if (!verified && !caseId) {
    return null;
  }

  const targetCaseId = verified?.caseId || caseId!;
  const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(targetCaseId) as
    | CaseRow
    | undefined;
  if (!caseRow) return null;

  const attempt = verified
    ? (db
        .prepare('SELECT * FROM payment_attempts WHERE gateway_order_id = ?')
        .get(verified.orderId) as Record<string, unknown> | undefined)
    : (db
        .prepare('SELECT * FROM payment_attempts WHERE case_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(targetCaseId) as Record<string, unknown> | undefined);

  return { db, shortCode, paymentToken, verified, caseRow, attempt };
}

router.get('/:codeOrToken', (req, res) => {
  const ctx = resolvePortalContext(String(req.params.codeOrToken));
  if (!ctx) {
    res.status(404).json({ error: 'Borrower portal link is invalid or expired' });
    return;
  }

  const { caseRow, attempt, paymentToken, shortCode } = ctx;
  const overdueNow =
    caseRow.status === 'PAID'
      ? 0
      : caseRow.overdue_amount > 0
        ? caseRow.overdue_amount
        : computeOverdueAmount(
            caseRow.emi_amount,
            caseRow.missed_emi_count,
            caseRow.outstanding_amount
          );

  const activePromise = ctx.db
    .prepare("SELECT id, promised_amount, promised_date, status FROM promises WHERE case_id = ? AND status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1")
    .get(caseRow.id) as Record<string, unknown> | undefined;

  const lastReceipt = ctx.db
    .prepare("SELECT receipt_no, utr, amount, updated_at FROM payment_attempts WHERE case_id = ? AND status = 'CAPTURED' ORDER BY updated_at DESC LIMIT 1")
    .get(caseRow.id) as Record<string, unknown> | undefined;

  res.json({
    shortCode,
    paymentToken,
    lenderName: 'RecoverIQ Partner NBFC',
    helpline: '1800-000-2026',
    summary: {
      caseId: caseRow.id,
      borrowerName: caseRow.anonymized_at ? 'Valued Customer' : caseRow.borrower_name,
      accountNoMasked: maskAccountNo(caseRow.account_last4),
      city: caseRow.city,
      state: caseRow.state,
      loanType: caseRow.loan_type,
      emiAmount: caseRow.emi_amount,
      overdueNow,
      totalOutstanding: caseRow.outstanding_amount,
      dpd: caseRow.dpd,
      status: caseRow.status,
      language: caseRow.language,
      hardshipFlag: caseRow.hardship_flag === 1,
      disputeReason: caseRow.dispute_reason,
      disputeSlaDueAt: caseRow.dispute_sla_due_at,
    },
    order: attempt || null,
    activePromise: activePromise || null,
    lastReceipt: lastReceipt || null,
  });
});

router.post('/:codeOrToken/pay', (req, res) => {
  const ctx = resolvePortalContext(String(req.params.codeOrToken));
  if (!ctx) {
    res.status(404).json({ error: 'Borrower portal link is invalid or expired' });
    return;
  }
  const { db, caseRow, attempt } = ctx;
  if (caseRow.status === 'PAID') {
    res.status(422).json({ error: 'This loan account is already marked PAID' });
    return;
  }
  if (caseRow.status === 'DISPUTED') {
    res.status(422).json({ error: 'Payments are paused while your dispute is under review' });
    return;
  }

  const overdueNow =
    caseRow.overdue_amount > 0
      ? caseRow.overdue_amount
      : computeOverdueAmount(
          caseRow.emi_amount,
          caseRow.missed_emi_count,
          caseRow.outstanding_amount
        );
  const amount = Math.max(100, Number(req.body?.amount || overdueNow || caseRow.emi_amount));
  const outcome = req.body?.outcome === 'FAIL' ? 'payment.failed' : 'payment.captured';

  let orderId = attempt ? String(attempt.gateway_order_id) : '';
  if (!orderId || String(attempt?.status) !== 'PENDING') {
    const order = paymentGateway.createOrder({
      caseId: caseRow.id,
      amount,
      borrowerName: caseRow.borrower_name,
      accountLast4: caseRow.account_last4,
    });
    orderId = order.orderId;
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT INTO payment_attempts (
        id, case_id, agent_id, amount, channel, gateway_order_id, payment_token, idempotency_key, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'DIGITAL_UPI', ?, ?, ?, 'PENDING', ?, ?)`
    ).run(
      uuidv4(),
      caseRow.id,
      caseRow.assigned_agent_id,
      amount,
      orderId,
      order.token,
      `portal-pay-${orderId}`,
      nowIso,
      nowIso
    );
    if (caseRow.status !== 'PAYMENT_PENDING') {
      assertCaseTransition(caseRow.status, 'PAYMENT_PENDING', { source: 'USER_ACTION' });
      db.prepare("UPDATE cases SET status = 'PAYMENT_PENDING', updated_at = ? WHERE id = ?").run(
        nowIso,
        caseRow.id
      );
    }
  }

  const envelope = paymentGateway.signWebhookPayload({
    event: outcome,
    order_id: orderId,
    case_id: caseRow.id,
    amount,
    utr: `UTR${Math.floor(100000000 + Math.random() * 899999999)}`,
    failure_reason: outcome === 'payment.failed' ? 'Borrower cancelled UPI request' : undefined,
  });

  const result = processVerifiedWebhook(
    envelope.rawBody,
    envelope.signature,
    req.ip,
    'BorrowerSelfServicePortal'
  );

  logAudit(db, {
    actorId: `borrower:${caseRow.id}`,
    actorRole: 'BORROWER_PORTAL',
    action: 'BORROWER_PORTAL_PAYMENT',
    entityType: 'case',
    entityId: caseRow.id,
    after: { orderId, amount, outcome, resultStatus: result.body.status },
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || undefined,
  });

  res.status(result.statusCode).json({
    ...result.body,
    webhookEventId: envelope.eventId,
  });
});

const portalPromiseSchema = z.object({
  promisedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  promisedAmount: z.coerce.number().positive().optional(),
});

router.post('/:codeOrToken/promise', (req, res) => {
  const ctx = resolvePortalContext(String(req.params.codeOrToken));
  if (!ctx) {
    res.status(404).json({ error: 'Invalid or expired link' });
    return;
  }
  const parsed = portalPromiseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { db, caseRow } = ctx;
  if (caseRow.status === 'PAID' || caseRow.status === 'DISPUTED') {
    res.status(422).json({ error: `Cannot submit promise when status is ${caseRow.status}` });
    return;
  }

  const amount =
    parsed.data.promisedAmount ||
    caseRow.overdue_amount ||
    caseRow.emi_amount;
  const nowIso = new Date().toISOString();
  const promiseId = uuidv4();

  assertCaseTransition(caseRow.status, 'PROMISED', { source: 'USER_ACTION' });
  db.prepare(
    `INSERT INTO promises (id, case_id, agent_id, promised_amount, promised_date, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)`
  ).run(
    promiseId,
    caseRow.id,
    caseRow.assigned_agent_id || 'portal',
    amount,
    parsed.data.promisedDate,
    nowIso
  );

  db.prepare("UPDATE cases SET status = 'PROMISED', updated_at = ? WHERE id = ?").run(
    nowIso,
    caseRow.id
  );
  db.prepare(
    `INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
     VALUES (?, ?, 'BORROWER_PORTAL_PROMISE', ?, ?, ?, ?)`
  ).run(
    uuidv4(),
    caseRow.id,
    'borrower-portal',
    `Borrower pledged via self-service portal: ₹${Math.round(amount).toLocaleString('en-IN')} by ${parsed.data.promisedDate}`,
    JSON.stringify({ promiseId, amount, promisedDate: parsed.data.promisedDate }),
    nowIso
  );

  recalculateCaseScoreAndChannel(caseRow.id);
  logAudit(db, {
    actorId: `borrower:${caseRow.id}`,
    actorRole: 'BORROWER_PORTAL',
    action: 'BORROWER_PORTAL_PROMISE',
    entityType: 'promise',
    entityId: promiseId,
    after: { caseId: caseRow.id, amount, promisedDate: parsed.data.promisedDate },
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || undefined,
  });

  broadcastEvent('case_updated', { caseId: caseRow.id, status: 'PROMISED' });
  res.status(201).json({ ok: true, promiseId, status: 'PROMISED', promisedDate: parsed.data.promisedDate, amount });
});

const hardshipSchema = z.object({
  reason: z.string().min(3).max(600),
  language: z.enum(['en', 'hi', 'mr', 'kn', 'gu', 'ta']).default('en'),
});

router.post('/:codeOrToken/hardship', (req, res) => {
  const ctx = resolvePortalContext(String(req.params.codeOrToken));
  if (!ctx) {
    res.status(404).json({ error: 'Invalid or expired link' });
    return;
  }
  const parsed = hardshipSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { db, caseRow } = ctx;
  if (caseRow.status === 'PAID') {
    res.status(422).json({ error: 'Account is already PAID' });
    return;
  }

  const nowIso = new Date().toISOString();
  const noteId = uuidv4();
  db.prepare(
    `INSERT INTO borrower_notes (
      id, case_id, agent_id, verbatim_text, language, reason_category,
      promised_date, sentiment, hardship_flag, confidence, extractor_used, confirmed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, 'JOB_LOSS', NULL, -0.55, 1, 0.95, 'borrower-portal-self-declare', ?, ?)`
  ).run(
    noteId,
    caseRow.id,
    caseRow.assigned_agent_id || 'borrower-portal',
    parsed.data.reason,
    parsed.data.language,
    nowIso,
    nowIso
  );

  db.prepare(
    `UPDATE cases
     SET hardship_flag = 1, latest_sentiment = -0.55, status = 'RESTRUCTURE', channel = 'ASSISTED_RESTRUCTURE',
         channel_reason = 'Borrower self-declared hardship via portal — Care Queue soft-touch only', updated_at = ?
     WHERE id = ?`
  ).run(nowIso, caseRow.id);

  db.prepare(
    `INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
     VALUES (?, ?, 'HARDSHIP_PORTAL_REQUEST', ?, ?, ?, ?)`
  ).run(
    uuidv4(),
    caseRow.id,
    'borrower-portal',
    `Borrower requested hardship support via portal: "${parsed.data.reason.slice(0, 120)}"`,
    JSON.stringify({ noteId, language: parsed.data.language }),
    nowIso
  );

  recalculateCaseScoreAndChannel(caseRow.id);
  logAudit(db, {
    actorId: `borrower:${caseRow.id}`,
    actorRole: 'BORROWER_PORTAL',
    action: 'BORROWER_PORTAL_HARDSHIP',
    entityType: 'case',
    entityId: caseRow.id,
    after: { status: 'RESTRUCTURE', channel: 'ASSISTED_RESTRUCTURE', reason: parsed.data.reason },
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || undefined,
  });

  broadcastEvent('case_updated', { caseId: caseRow.id, status: 'RESTRUCTURE' });
  res.status(201).json({
    ok: true,
    status: 'RESTRUCTURE',
    channel: 'ASSISTED_RESTRUCTURE',
    message: 'Your account has been moved to our soft-touch Care Desk. A specialist will assist with flexible options.',
  });
});

const portalDisputeSchema = z.object({
  reason: z.string().min(5).max(500),
});

router.post('/:codeOrToken/dispute', (req, res) => {
  const ctx = resolvePortalContext(String(req.params.codeOrToken));
  if (!ctx) {
    res.status(404).json({ error: 'Invalid or expired link' });
    return;
  }
  const parsed = portalDisputeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { db, caseRow } = ctx;
  if (caseRow.status === 'PAID') {
    res.status(422).json({ error: 'Cannot dispute a settled PAID account' });
    return;
  }

  const escCfg = getConfigValue<EscalationConfig>(db, 'escalation_config');
  const slaDue = new Date(Date.now() + escCfg.disputeSlaHours * 3600_000).toISOString();
  const agentRow = caseRow.assigned_agent_id
    ? (db.prepare('SELECT manager_id FROM users WHERE id = ?').get(caseRow.assigned_agent_id) as
        | { manager_id: string | null }
        | undefined)
    : undefined;
  const ownerId = agentRow?.manager_id || 'l2-mh-pune';
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE cases
     SET status = 'DISPUTED', dispute_reason = ?, dispute_owner_id = ?, dispute_sla_due_at = ?, updated_at = ?
     WHERE id = ?`
  ).run(parsed.data.reason, ownerId, slaDue, nowIso, caseRow.id);

  db.prepare(
    `INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
     VALUES (?, ?, 'DISPUTE_PORTAL_RAISED', ?, ?, ?, ?)`
  ).run(
    uuidv4(),
    caseRow.id,
    'borrower-portal',
    `Borrower raised dispute via portal (${parsed.data.reason}) — Hold active, SLA due ${slaDue.slice(0, 16)}`,
    JSON.stringify({ ownerId, slaDue, reason: parsed.data.reason }),
    nowIso
  );

  recalculateCaseScoreAndChannel(caseRow.id);
  logAudit(db, {
    actorId: `borrower:${caseRow.id}`,
    actorRole: 'BORROWER_PORTAL',
    action: 'BORROWER_PORTAL_DISPUTE',
    entityType: 'case',
    entityId: caseRow.id,
    before: { status: caseRow.status },
    after: { status: 'DISPUTED', ownerId, slaDue, reason: parsed.data.reason },
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || undefined,
  });

  broadcastEvent('case_updated', { caseId: caseRow.id, status: 'DISPUTED' });
  res.status(201).json({ ok: true, status: 'DISPUTED', disputeSlaDueAt: slaDue, disputeOwnerId: ownerId });
});

export default router;

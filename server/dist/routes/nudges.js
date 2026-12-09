import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { messagingAdapter } from '../adapters/messaging.js';
import { paymentGateway } from '../adapters/paymentGateway.js';
import { getDb } from '../db/connection.js';
import { assertCaseInScope, authenticate, buildCaseScopeSql, } from '../middleware/auth.js';
import { logAudit } from '../services/auditService.js';
import { checkAndLogCompliance } from '../services/complianceEngine.js';
import { createShortLink, resolvePublicBaseUrl } from '../services/linkService.js';
import { computeOverdueAmount } from '../services/scoringService.js';
import { broadcastEvent } from '../services/sseService.js';
const router = Router();
const nudgeSchema = z.object({
    caseId: z.string().min(1),
    channel: z.enum(['SMS', 'WHATSAPP', 'EMAIL']).default('WHATSAPP'),
    language: z.enum(['en', 'hi', 'mr', 'kn', 'gu', 'ta']).optional(),
    templateCode: z
        .enum(['REMINDER_SOFT', 'PAYMENT_LINK', 'RESTRUCTURE_OFFER', 'FIRM_NOTICE'])
        .default('PAYMENT_LINK'),
    simulatedHour: z.coerce.number().int().min(0).max(23).optional(),
});
router.post('/preview', authenticate, (req, res) => {
    const parsed = nudgeSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
    }
    const db = getDb();
    if (!assertCaseInScope(db, req, res, parsed.data.caseId))
        return;
    const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(parsed.data.caseId);
    const lang = (parsed.data.language || caseRow.language || 'en');
    const overdueNow = caseRow.overdue_amount > 0
        ? caseRow.overdue_amount
        : computeOverdueAmount(caseRow.emi_amount, caseRow.missed_emi_count, caseRow.outstanding_amount);
    const order = paymentGateway.createOrder({
        caseId: caseRow.id,
        amount: overdueNow,
        borrowerName: caseRow.borrower_name,
        accountLast4: caseRow.account_last4,
    });
    const baseUrl = resolvePublicBaseUrl(req);
    const shortCode = createShortLink(db, { paymentToken: order.token, caseId: caseRow.id });
    const paymentLink = `${baseUrl}/p/${shortCode}`;
    const rendered = messagingAdapter.renderTemplate({
        borrowerName: caseRow.borrower_name,
        accountLast4: caseRow.account_last4,
        amountInr: overdueNow,
        language: lang,
        templateCode: parsed.data.templateCode,
        paymentLink,
    });
    res.json({
        channel: parsed.data.channel,
        language: lang,
        templateCode: parsed.data.templateCode,
        paymentLink,
        shortCode,
        overdueNow,
        subject: rendered.subject,
        messageBody: rendered.body,
    });
});
router.post('/send', authenticate, (req, res) => {
    const parsed = nudgeSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
    }
    const db = getDb();
    const { caseId, channel, templateCode, simulatedHour } = parsed.data;
    if (!assertCaseInScope(db, req, res, caseId))
        return;
    const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId);
    const actionType = channel === 'WHATSAPP' ? 'NUDGE_WHATSAPP' : channel === 'SMS' ? 'NUDGE_SMS' : 'NUDGE_EMAIL';
    const compliance = checkAndLogCompliance(db, {
        caseRow,
        agentId: req.user.id,
        actionType,
        simulatedHour,
        harshTone: templateCode === 'FIRM_NOTICE',
    });
    if (!compliance.allowed) {
        logAudit(db, {
            actorId: req.user.id,
            actorRole: req.user.role,
            action: 'COMPLIANCE_NUDGE_BLOCKED',
            entityType: 'case',
            entityId: caseId,
            after: { channel, ruleCode: compliance.ruleCode, reason: compliance.reason },
            ipAddress: req.ip,
            userAgent: req.get('user-agent') || undefined,
        });
        res.status(422).json({
            error: compliance.reason,
            ruleCode: compliance.ruleCode,
            compliance,
        });
        return;
    }
    const lang = (parsed.data.language || caseRow.language || 'en');
    const overdueNow = caseRow.overdue_amount > 0
        ? caseRow.overdue_amount
        : computeOverdueAmount(caseRow.emi_amount, caseRow.missed_emi_count, caseRow.outstanding_amount);
    const order = paymentGateway.createOrder({
        caseId: caseRow.id,
        amount: overdueNow,
        borrowerName: caseRow.borrower_name,
        accountLast4: caseRow.account_last4,
    });
    const shortCode = createShortLink(db, { paymentToken: order.token, caseId: caseRow.id });
    const paymentLink = `${resolvePublicBaseUrl(req)}/p/${shortCode}`;
    const rendered = messagingAdapter.renderTemplate({
        borrowerName: caseRow.borrower_name,
        accountLast4: caseRow.account_last4,
        amountInr: overdueNow,
        language: lang,
        templateCode: templateCode,
        paymentLink,
    });
    const nowIso = new Date().toISOString();
    // Create a pending payment attempt so clicking the borrower link works seamlessly
    db.prepare(`INSERT INTO payment_attempts (
      id, case_id, agent_id, amount, channel, gateway_order_id, payment_token, idempotency_key, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'DIGITAL_UPI', ?, ?, ?, 'PENDING', ?, ?)`).run(uuidv4(), caseRow.id, req.user.id, overdueNow, order.orderId, order.token, `nudge-pay-${order.orderId}`, nowIso, nowIso);
    const delivery = messagingAdapter.send(channel, `XXXXXX${caseRow.phone_last4}`, rendered.body);
    const nudgeId = uuidv4();
    db.prepare(`INSERT INTO nudges (
      id, case_id, agent_id, channel, language, template_code, message_body,
      payment_link, delivery_status, cost_inr, provider_ref, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(nudgeId, caseRow.id, req.user.id, channel, lang, templateCode, rendered.body, paymentLink, delivery.deliveryStatus, delivery.costInr, delivery.providerRef, nowIso);
    db.prepare(`INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
     VALUES (?, ?, 'NUDGE_SENT', ?, ?, ?, ?)`).run(uuidv4(), caseRow.id, req.user.id, `Sent ${channel} nudge (${lang.toUpperCase()}, ${templateCode}) — ${delivery.deliveryStatus}`, JSON.stringify({ nudgeId, channel, deliveryStatus: delivery.deliveryStatus, paymentLink }), nowIso);
    logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: 'NUDGE_DISPATCHED',
        entityType: 'nudge',
        entityId: nudgeId,
        after: { caseId, channel, language: lang, templateCode, deliveryStatus: delivery.deliveryStatus },
        ipAddress: req.ip,
        userAgent: req.get('user-agent') || undefined,
    });
    broadcastEvent('nudge_sent', { caseId, channel, nudgeId });
    res.status(201).json({
        ok: true,
        nudge: {
            id: nudgeId,
            caseId,
            channel,
            language: lang,
            templateCode,
            messageBody: rendered.body,
            paymentLink,
            shortCode,
            paymentToken: order.token,
            deliveryStatus: delivery.deliveryStatus,
            costInr: delivery.costInr,
            events: delivery.events,
        },
        compliance,
    });
});
router.get('/recent', authenticate, (req, res) => {
    const db = getDb();
    const scope = buildCaseScopeSql(req.user, 'c');
    const rows = db
        .prepare(`SELECT n.*, c.borrower_name, c.city, c.state
       FROM nudges n
       JOIN cases c ON c.id = n.case_id
       WHERE (${scope.sql})
       ORDER BY n.created_at DESC
       LIMIT 30`)
        .all(...scope.params);
    res.json({ nudges: rows });
});
export default router;

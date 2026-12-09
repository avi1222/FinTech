import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { getConfigValue } from '../db/migrations.js';
import { assertCaseInScope, authenticate, buildCaseScopeSql, } from '../middleware/auth.js';
import { withIdempotency } from '../middleware/idempotency.js';
import { logAudit } from '../services/auditService.js';
import { checkAndLogCompliance } from '../services/complianceEngine.js';
import { decryptField, maskAccountNo, maskAddress, maskPhone, } from '../services/cryptoService.js';
import { broadcastEvent } from '../services/sseService.js';
import { recalculateCaseScoreAndChannel } from './settings.js';
const router = Router();
export function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) *
            Math.cos(toRad(lat2)) *
            Math.sin(dLon / 2) *
            Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c);
}
export function formatMaskedCase(row) {
    return {
        id: row.id,
        accountNoMasked: maskAccountNo(row.account_last4),
        accountLast4: row.account_last4,
        borrowerName: row.anonymized_at ? 'ANONYMIZED BORROWER' : row.borrower_name,
        phoneMasked: maskPhone(row.phone_last4),
        addressMasked: row.anonymized_at
            ? `ANONYMIZED, ${row.city}, ${row.state} - ${row.pincode}`
            : maskAddress(row.city, row.state, row.pincode),
        city: row.city,
        state: row.state,
        pincode: row.pincode,
        lat: row.lat,
        lng: row.lng,
        loanType: row.loan_type,
        emiAmount: row.emi_amount,
        missedEmiCount: row.missed_emi_count,
        outstandingAmount: row.outstanding_amount,
        originalOutstanding: row.original_outstanding,
        dpd: row.dpd,
        dpdBucket: row.dpd_bucket,
        isDefault: Boolean(row.is_default),
        status: row.status,
        language: row.language,
        consents: {
            sms: Boolean(row.sms_consent),
            whatsapp: Boolean(row.whatsapp_consent),
            email: Boolean(row.email_consent),
            call: Boolean(row.call_consent),
        },
        paymentHistory: JSON.parse(row.payment_history_json || '[]'),
        riskScore: row.risk_score,
        riskReasons: JSON.parse(row.risk_reasons_json || '[]'),
        channel: row.channel,
        channelReason: row.channel_reason,
        hardshipFlag: Boolean(row.hardship_flag),
        brokenPtpCount: row.broken_ptp_count,
        noContactCount: row.no_contact_count,
        latestSentiment: row.latest_sentiment,
        assignedAgentId: row.assigned_agent_id,
        assignedAgentName: row.agent_name || null,
        disputeReason: row.dispute_reason,
        disputeOwnerId: row.dispute_owner_id,
        disputeSlaDueAt: row.dispute_sla_due_at,
        isSynthetic: Boolean(row.is_synthetic),
        anonymizedAt: row.anonymized_at,
        closedAt: row.closed_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}
router.get('/', authenticate, (req, res) => {
    const db = getDb();
    const user = req.user;
    const scope = buildCaseScopeSql(user, 'c');
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    const offset = (page - 1) * limit;
    const conditions = [`(${scope.sql})`];
    const params = [...scope.params];
    if (req.query.status && req.query.status !== 'ALL') {
        conditions.push('c.status = ?');
        params.push(String(req.query.status));
    }
    if (req.query.channel && req.query.channel !== 'ALL') {
        conditions.push('c.channel = ?');
        params.push(String(req.query.channel));
    }
    if (req.query.dpdBucket && req.query.dpdBucket !== 'ALL') {
        conditions.push('c.dpd_bucket = ?');
        params.push(String(req.query.dpdBucket));
    }
    if (req.query.state && req.query.state !== 'ALL') {
        conditions.push('c.state = ?');
        params.push(String(req.query.state));
    }
    if (req.query.city && req.query.city !== 'ALL') {
        conditions.push('c.city = ?');
        params.push(String(req.query.city));
    }
    if (req.query.loanType && req.query.loanType !== 'ALL') {
        conditions.push('c.loan_type = ?');
        params.push(String(req.query.loanType));
    }
    if (req.query.isDefault === 'true' || req.query.isDefault === '1') {
        conditions.push('c.is_default = 1');
    }
    if (req.query.agentId) {
        conditions.push('c.assigned_agent_id = ?');
        params.push(String(req.query.agentId));
    }
    if (req.query.search) {
        const q = `%${String(req.query.search).trim()}%`;
        conditions.push('(c.borrower_name LIKE ? OR c.account_last4 LIKE ? OR c.city LIKE ? OR c.pincode LIKE ? OR c.id LIKE ?)');
        params.push(q, q, q, q, q);
    }
    const whereSql = conditions.join(' AND ');
    const sortKey = String(req.query.sort || 'risk_desc');
    const orderSql = sortKey === 'dpd_desc'
        ? 'c.dpd DESC, c.risk_score DESC'
        : sortKey === 'amount_desc'
            ? 'c.outstanding_amount DESC, c.risk_score DESC'
            : "CASE WHEN c.status = 'PAID' THEN 1 ELSE 0 END ASC, c.risk_score DESC, c.dpd DESC";
    const totalRow = db
        .prepare(`SELECT COUNT(*) as total FROM cases c WHERE ${whereSql}`)
        .get(...params);
    const rows = db
        .prepare(`SELECT c.*, u.name as agent_name
       FROM cases c
       LEFT JOIN users u ON u.id = c.assigned_agent_id
       WHERE ${whereSql}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`)
        .all(...params, limit, offset);
    res.json({
        cases: rows.map(formatMaskedCase),
        pagination: {
            page,
            limit,
            total: totalRow.total,
            totalPages: Math.max(1, Math.ceil(totalRow.total / limit)),
        },
    });
});
router.get('/:id', authenticate, (req, res) => {
    const db = getDb();
    const caseId = String(req.params.id);
    if (!assertCaseInScope(db, req, res, caseId))
        return;
    const row = db
        .prepare(`SELECT c.*, u.name as agent_name
       FROM cases c
       LEFT JOIN users u ON u.id = c.assigned_agent_id
       WHERE c.id = ?`)
        .get(caseId);
    if (!row) {
        res.status(404).json({ error: 'Case not found' });
        return;
    }
    const notes = db
        .prepare(`SELECT bn.*, u.name as agent_name
       FROM borrower_notes bn
       LEFT JOIN users u ON u.id = bn.agent_id
       WHERE bn.case_id = ?
       ORDER BY bn.created_at DESC`)
        .all(caseId);
    const promises = db
        .prepare('SELECT * FROM promises WHERE case_id = ? ORDER BY created_at DESC')
        .all(caseId);
    const payments = db
        .prepare('SELECT * FROM payment_attempts WHERE case_id = ? ORDER BY created_at DESC')
        .all(caseId);
    const visits = db
        .prepare('SELECT * FROM visit_checkins WHERE case_id = ? ORDER BY created_at DESC')
        .all(caseId);
    const nudges = db
        .prepare('SELECT * FROM nudges WHERE case_id = ? ORDER BY created_at DESC')
        .all(caseId);
    const timeline = db
        .prepare(`SELECT ce.*, u.name as actor_name
       FROM case_events ce
       LEFT JOIN users u ON u.id = ce.actor_id
       WHERE ce.case_id = ?
       ORDER BY ce.created_at DESC`)
        .all(caseId);
    res.json({
        case: formatMaskedCase(row),
        notes,
        promises,
        payments,
        visits,
        nudges,
        timeline,
    });
});
router.get('/:id/timeline', authenticate, (req, res) => {
    const db = getDb();
    const caseId = String(req.params.id);
    if (!assertCaseInScope(db, req, res, caseId))
        return;
    const events = db
        .prepare(`SELECT ce.*, u.name as actor_name
       FROM case_events ce
       LEFT JOIN users u ON u.id = ce.actor_id
       WHERE ce.case_id = ?
       ORDER BY ce.created_at DESC`)
        .all(caseId);
    res.json({ timeline: events });
});
router.post('/:id/unmask', authenticate, (req, res) => {
    const db = getDb();
    const caseId = String(req.params.id);
    if (!assertCaseInScope(db, req, res, caseId))
        return;
    const user = req.user;
    const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId);
    if (row.anonymized_at) {
        res.status(410).json({ error: 'Case PII has been anonymized by retention policy' });
        return;
    }
    const reason = String(req.body?.reason || 'Borrower contact verification').slice(0, 200);
    const unmasked = {
        accountNo: decryptField(row.account_no_enc),
        phone: decryptField(row.phone_enc),
        address: decryptField(row.address_enc),
    };
    logAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'PII_UNMASKED',
        entityType: 'case',
        entityId: caseId,
        after: { reason, accountLast4: row.account_last4 },
        ipAddress: req.ip,
        userAgent: req.get('user-agent') || undefined,
    });
    res.json(unmasked);
});
const callLogSchema = z.object({
    outcome: z.enum(['CONNECTED', 'NO_ANSWER', 'SWITCHED_OFF', 'CALLBACK_REQUESTED', 'PROMISE_GIVEN']),
    durationSec: z.coerce.number().int().min(0).default(45),
    notes: z.string().max(500).default(''),
    simulatedHour: z.coerce.number().int().min(0).max(23).optional(),
});
router.post('/:id/calls', authenticate, withIdempotency, (req, res) => {
    const parsed = callLogSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
    }
    const db = getDb();
    const caseId = String(req.params.id);
    if (!assertCaseInScope(db, req, res, caseId))
        return;
    const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId);
    const compliance = checkAndLogCompliance(db, {
        caseRow,
        agentId: req.user.id,
        actionType: 'CALL_LOG',
        simulatedHour: parsed.data.simulatedHour,
    });
    if (!compliance.allowed) {
        res.status(422).json({
            error: compliance.reason,
            ruleCode: compliance.ruleCode,
            compliance,
        });
        return;
    }
    const nowIso = new Date().toISOString();
    const evtId = uuidv4();
    if (parsed.data.outcome === 'NO_ANSWER' || parsed.data.outcome === 'SWITCHED_OFF') {
        db.prepare('UPDATE cases SET no_contact_count = no_contact_count + 1, updated_at = ? WHERE id = ?').run(nowIso, caseId);
    }
    db.prepare(`INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
     VALUES (?, ?, 'CALL_LOGGED', ?, ?, ?, ?)`).run(evtId, caseId, req.user.id, `Call logged (${parsed.data.outcome}, ${parsed.data.durationSec}s)${parsed.data.notes ? ': ' + parsed.data.notes : ''}`, JSON.stringify(parsed.data), nowIso);
    recalculateCaseScoreAndChannel(caseId);
    logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: 'CALL_LOGGED',
        entityType: 'case',
        entityId: caseId,
        after: parsed.data,
        ipAddress: req.ip,
        userAgent: req.get('user-agent') || undefined,
    });
    broadcastEvent('case_updated', { caseId, type: 'CALL_LOGGED' });
    res.status(201).json({ ok: true, eventId: evtId, compliance });
});
const visitSchema = z.object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
    outcome: z.enum(['MET_BORROWER', 'DOOR_LOCKED', 'SHIFTED', 'COLLECTED', 'NEIGHBOUR_INFO']),
    remarks: z.string().max(500).default(''),
    simulatedHour: z.coerce.number().int().min(0).max(23).optional(),
});
router.post('/:id/visits', authenticate, withIdempotency, (req, res) => {
    const parsed = visitSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
    }
    const db = getDb();
    const caseId = String(req.params.id);
    if (!assertCaseInScope(db, req, res, caseId))
        return;
    const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId);
    const compliance = checkAndLogCompliance(db, {
        caseRow,
        agentId: req.user.id,
        actionType: 'VISIT_CHECKIN',
        simulatedHour: parsed.data.simulatedHour,
    });
    if (!compliance.allowed) {
        res.status(422).json({
            error: compliance.reason,
            ruleCode: compliance.ruleCode,
            compliance,
        });
        return;
    }
    const distanceMeters = haversineMeters(caseRow.lat, caseRow.lng, parsed.data.lat, parsed.data.lng);
    const flaggedDistance = distanceMeters > 500 ? 1 : 0;
    const visitId = uuidv4();
    const nowIso = new Date().toISOString();
    db.prepare(`
    INSERT INTO visit_checkins (
      id, case_id, agent_id, lat, lng, distance_meters, flagged_distance, outcome, remarks, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(visitId, caseId, req.user.id, parsed.data.lat, parsed.data.lng, distanceMeters, flaggedDistance, parsed.data.outcome, parsed.data.remarks, nowIso);
    if (parsed.data.outcome === 'DOOR_LOCKED' || parsed.data.outcome === 'SHIFTED') {
        db.prepare('UPDATE cases SET no_contact_count = no_contact_count + 1, updated_at = ? WHERE id = ?').run(nowIso, caseId);
    }
    db.prepare(`INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
     VALUES (?, ?, 'VISIT_CHECKIN', ?, ?, ?, ?)`).run(uuidv4(), caseId, req.user.id, `Field check-in (${parsed.data.outcome}) — ${distanceMeters}m from borrower address${flaggedDistance ? ' [FLAGGED >500m]' : ''}`, JSON.stringify({
        visitId,
        distanceMeters,
        flaggedDistance: Boolean(flaggedDistance),
        outcome: parsed.data.outcome,
    }), nowIso);
    recalculateCaseScoreAndChannel(caseId);
    logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: 'FIELD_VISIT_CHECKIN',
        entityType: 'visit_checkin',
        entityId: visitId,
        after: { caseId, distanceMeters, flaggedDistance: Boolean(flaggedDistance), outcome: parsed.data.outcome },
        ipAddress: req.ip,
        userAgent: req.get('user-agent') || undefined,
    });
    broadcastEvent('visit_checkin', { caseId, visitId, distanceMeters, flaggedDistance: Boolean(flaggedDistance) });
    res.status(201).json({
        ok: true,
        visit: {
            id: visitId,
            case_id: caseId,
            lat: parsed.data.lat,
            lng: parsed.data.lng,
            distance_meters: distanceMeters,
            flagged_distance: flaggedDistance,
            outcome: parsed.data.outcome,
            remarks: parsed.data.remarks,
            created_at: nowIso,
        },
    });
});
const disputeSchema = z.object({
    reason: z.string().min(5).max(500),
});
router.post('/:id/disputes', authenticate, withIdempotency, (req, res) => {
    const parsed = disputeSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
    }
    const db = getDb();
    const caseId = String(req.params.id);
    if (!assertCaseInScope(db, req, res, caseId))
        return;
    const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId);
    if (caseRow.status === 'PAID') {
        res.status(422).json({ error: 'Cannot raise a dispute on a PAID case' });
        return;
    }
    const escCfg = getConfigValue(db, 'escalation_config');
    const slaDue = new Date(Date.now() + escCfg.disputeSlaHours * 3600_000).toISOString();
    const agentRow = caseRow.assigned_agent_id
        ? db.prepare('SELECT manager_id FROM users WHERE id = ?').get(caseRow.assigned_agent_id)
        : undefined;
    const ownerId = agentRow?.manager_id || 'l2-mh-pune';
    const nowIso = new Date().toISOString();
    db.prepare(`UPDATE cases
     SET status = 'DISPUTED', dispute_reason = ?, dispute_owner_id = ?, dispute_sla_due_at = ?, updated_at = ?
     WHERE id = ?`).run(parsed.data.reason, ownerId, slaDue, nowIso, caseId);
    db.prepare(`INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
     VALUES (?, ?, 'DISPUTE_RAISED', ?, ?, ?, ?)`).run(uuidv4(), caseId, req.user.id, `Dispute raised (${parsed.data.reason}) — Hold active, SLA due ${slaDue.slice(0, 16)}`, JSON.stringify({ ownerId, slaDue, reason: parsed.data.reason }), nowIso);
    logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: 'DISPUTE_RAISED',
        entityType: 'case',
        entityId: caseId,
        before: { status: caseRow.status },
        after: { status: 'DISPUTED', ownerId, slaDue, reason: parsed.data.reason },
        ipAddress: req.ip,
        userAgent: req.get('user-agent') || undefined,
    });
    broadcastEvent('case_updated', { caseId, status: 'DISPUTED' });
    res.status(201).json({ ok: true, status: 'DISPUTED', disputeOwnerId: ownerId, disputeSlaDueAt: slaDue });
});
export default router;

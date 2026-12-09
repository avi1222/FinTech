import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { getConfigValue } from '../db/migrations.js';
import { assertCaseInScope, authenticate } from '../middleware/auth.js';
import { logAudit } from '../services/auditService.js';
import { checkAndLogCompliance } from '../services/complianceEngine.js';
import { haversineMeters } from './cases.js';
import { recalculateCaseScoreAndChannel } from './settings.js';
const router = Router();
const syncItemSchema = z.object({
    idempotencyKey: z.string().min(6),
    caseId: z.string().min(1),
    actionType: z.enum(['CALL_LOG', 'VISIT_CHECKIN', 'DISPUTE', 'PROMISE']),
    payload: z.record(z.unknown()),
    queuedAt: z.string().optional(),
});
const replaySchema = z.object({
    items: z.array(syncItemSchema).max(50),
});
router.post('/replay', authenticate, (req, res) => {
    const parsed = replaySchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
    }
    const db = getDb();
    const user = req.user;
    let processed = 0;
    let deduplicated = 0;
    let failed = 0;
    const results = [];
    for (const item of parsed.data.items) {
        const seen = db
            .prepare('SELECT status_code, response_json FROM idempotency_keys WHERE key = ?')
            .get(item.idempotencyKey);
        if (seen) {
            deduplicated++;
            results.push({
                idempotencyKey: item.idempotencyKey,
                caseId: item.caseId,
                status: 'DEDUPLICATED',
                detail: 'Already synced previously (idempotent skip)',
            });
            continue;
        }
        if (!assertCaseInScope(db, req, res, item.caseId)) {
            return;
        }
        const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(item.caseId);
        const nowIso = new Date().toISOString();
        try {
            let detail = '';
            if (item.actionType === 'CALL_LOG') {
                const comp = checkAndLogCompliance(db, {
                    caseRow,
                    agentId: user.id,
                    actionType: 'CALL_LOG',
                });
                if (!comp.allowed) {
                    throw new Error(comp.reason);
                }
                const outcome = String(item.payload.outcome || 'CONNECTED');
                const notes = String(item.payload.notes || '');
                db.prepare(`INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
           VALUES (?, ?, 'CALL_LOGGED', ?, ?, ?, ?)`).run(uuidv4(), item.caseId, user.id, `[Offline Sync] Call logged (${outcome})${notes ? ': ' + notes : ''}`, JSON.stringify({ ...item.payload, syncedFromOffline: true }), nowIso);
                detail = `Synced offline call log (${outcome})`;
            }
            else if (item.actionType === 'VISIT_CHECKIN') {
                const comp = checkAndLogCompliance(db, {
                    caseRow,
                    agentId: user.id,
                    actionType: 'VISIT_CHECKIN',
                });
                if (!comp.allowed) {
                    throw new Error(comp.reason);
                }
                const lat = Number(item.payload.lat ?? caseRow.lat);
                const lng = Number(item.payload.lng ?? caseRow.lng);
                const outcome = String(item.payload.outcome || 'MET_BORROWER');
                const remarks = String(item.payload.remarks || '');
                const dist = haversineMeters(caseRow.lat, caseRow.lng, lat, lng);
                const flagged = dist > 500 ? 1 : 0;
                const visitId = uuidv4();
                db.prepare(`INSERT INTO visit_checkins (
            id, case_id, agent_id, lat, lng, distance_meters, flagged_distance, outcome, remarks, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(visitId, item.caseId, user.id, lat, lng, dist, flagged, outcome, remarks, nowIso);
                db.prepare(`INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
           VALUES (?, ?, 'VISIT_CHECKIN', ?, ?, ?, ?)`).run(uuidv4(), item.caseId, user.id, `[Offline Sync] Visit check-in (${outcome}, ${dist}m)`, JSON.stringify({ visitId, dist, flagged: Boolean(flagged), syncedFromOffline: true }), nowIso);
                detail = `Synced offline visit (${dist}m)`;
            }
            else if (item.actionType === 'PROMISE') {
                const amount = Number(item.payload.promisedAmount || caseRow.emi_amount);
                const promisedDate = String(item.payload.promisedDate || nowIso.slice(0, 10));
                db.prepare(`INSERT INTO promises (id, case_id, agent_id, promised_amount, promised_date, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)`).run(uuidv4(), item.caseId, user.id, amount, promisedDate, nowIso);
                if (caseRow.status !== 'PAID' && caseRow.status !== 'DISPUTED') {
                    db.prepare("UPDATE cases SET status = 'PROMISED', updated_at = ? WHERE id = ?").run(nowIso, item.caseId);
                }
                db.prepare(`INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
           VALUES (?, ?, 'PROMISE_CREATED', ?, ?, ?, ?)`).run(uuidv4(), item.caseId, user.id, `[Offline Sync] Promise to pay ₹${amount.toLocaleString('en-IN')} on ${promisedDate}`, JSON.stringify({ amount, promisedDate, syncedFromOffline: true }), nowIso);
                detail = `Synced offline promise (${promisedDate})`;
            }
            else if (item.actionType === 'DISPUTE') {
                const reason = String(item.payload.reason || 'Billing dispute');
                const escCfg = getConfigValue(db, 'escalation_config');
                const slaDue = new Date(Date.now() + escCfg.disputeSlaHours * 3600_000).toISOString();
                db.prepare("UPDATE cases SET status = 'DISPUTED', dispute_reason = ?, dispute_sla_due_at = ?, updated_at = ? WHERE id = ?").run(reason, slaDue, nowIso, item.caseId);
                detail = 'Synced offline dispute';
            }
            recalculateCaseScoreAndChannel(item.caseId);
            db.prepare(`INSERT INTO idempotency_keys (key, actor_id, endpoint, status_code, response_json, created_at)
         VALUES (?, ?, '/api/sync/replay', 200, ?, ?)`).run(item.idempotencyKey, user.id, JSON.stringify({ detail }), nowIso);
            logAudit(db, {
                actorId: user.id,
                actorRole: user.role,
                action: 'OFFLINE_ACTION_SYNCED',
                entityType: 'case',
                entityId: item.caseId,
                after: { actionType: item.actionType, idempotencyKey: item.idempotencyKey, detail },
            });
            processed++;
            results.push({
                idempotencyKey: item.idempotencyKey,
                caseId: item.caseId,
                status: 'PROCESSED',
                detail,
            });
        }
        catch (err) {
            failed++;
            results.push({
                idempotencyKey: item.idempotencyKey,
                caseId: item.caseId,
                status: 'FAILED',
                detail: err.message,
            });
        }
    }
    res.json({ processed, deduplicated, failed, results });
});
export default router;

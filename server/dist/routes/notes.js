import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { insightExtractor } from '../adapters/insightExtractor.js';
import { getDb } from '../db/connection.js';
import { assertCaseInScope, authenticate } from '../middleware/auth.js';
import { logAudit } from '../services/auditService.js';
import { getSimulatedNow } from '../services/clockService.js';
import { broadcastEvent } from '../services/sseService.js';
import { recalculateCaseScoreAndChannel } from './settings.js';
const router = Router();
const extractSchema = z.object({
    verbatimText: z.string().min(2).max(2000),
    language: z.enum(['en', 'hi', 'mr', 'kn', 'gu', 'ta']).default('en'),
});
router.post('/cases/:id/notes/extract', authenticate, async (req, res) => {
    const parsed = extractSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
    }
    const db = getDb();
    const caseId = String(req.params.id);
    if (!assertCaseInScope(db, req, res, caseId))
        return;
    const refDate = getSimulatedNow(db);
    const insight = await insightExtractor.extract(parsed.data.verbatimText, parsed.data.language, refDate);
    res.json({
        verbatimText: parsed.data.verbatimText,
        language: parsed.data.language,
        suggestion: insight,
    });
});
const saveNoteSchema = z.object({
    verbatimText: z.string().min(2).max(2000),
    language: z.enum(['en', 'hi', 'mr', 'kn', 'gu', 'ta']).default('en'),
    reasonCategory: z.enum([
        'JOB_LOSS',
        'MEDICAL',
        'BUSINESS_SLOWDOWN',
        'CROP_SEASONAL',
        'DISPUTE',
        'UNWILLING',
        'FORGOT',
        'COOPERATIVE_COMMITMENT',
    ]),
    promisedDate: z.string().nullable().optional(),
    sentiment: z.coerce.number().min(-1).max(1),
    hardshipFlag: z.boolean(),
    confidence: z.coerce.number().min(0).max(1).default(0.85),
    extractorUsed: z.string().default('multilingual-lexicon-v1'),
    createPromise: z.boolean().optional(),
});
router.post('/cases/:id/notes', authenticate, (req, res) => {
    const parsed = saveNoteSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.message });
        return;
    }
    const db = getDb();
    const caseId = String(req.params.id);
    if (!assertCaseInScope(db, req, res, caseId))
        return;
    const caseRow = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId);
    const noteId = uuidv4();
    const nowIso = new Date().toISOString();
    const data = parsed.data;
    // Store immutable verbatim_text alongside agent-confirmed insights
    db.prepare(`INSERT INTO borrower_notes (
      id, case_id, agent_id, verbatim_text, language, reason_category,
      promised_date, sentiment, hardship_flag, confidence, extractor_used, confirmed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(noteId, caseId, req.user.id, data.verbatimText, // Never overwritten
    data.language, data.reasonCategory, data.promisedDate || null, data.sentiment, data.hardshipFlag ? 1 : 0, data.confidence, data.extractorUsed, nowIso, nowIso);
    const nextHardship = data.hardshipFlag || caseRow.hardship_flag === 1 ? 1 : 0;
    let nextStatus = caseRow.status;
    if (nextHardship === 1 && (caseRow.status === 'OVERDUE' || caseRow.status === 'ESCALATED')) {
        nextStatus = 'RESTRUCTURE';
    }
    db.prepare(`UPDATE cases
     SET latest_sentiment = ?, hardship_flag = ?, status = ?, updated_at = ?
     WHERE id = ?`).run(data.sentiment, nextHardship, nextStatus, nowIso, caseId);
    if (data.createPromise && data.promisedDate && caseRow.status !== 'PAID' && caseRow.status !== 'DISPUTED') {
        db.prepare(`INSERT INTO promises (id, case_id, agent_id, promised_amount, promised_date, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?)`).run(uuidv4(), caseId, req.user.id, caseRow.emi_amount, data.promisedDate, nowIso);
        if (!nextHardship) {
            db.prepare("UPDATE cases SET status = 'PROMISED', updated_at = ? WHERE id = ?").run(nowIso, caseId);
        }
    }
    db.prepare(`INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
     VALUES (?, ?, 'BORROWER_NOTE', ?, ?, ?, ?)`).run(uuidv4(), caseId, req.user.id, `Verbatim note (${data.language.toUpperCase()}): "${data.verbatimText.slice(0, 80)}${data.verbatimText.length > 80 ? '…' : ''}" -> ${data.reasonCategory} (sentiment ${data.sentiment})`, JSON.stringify({
        noteId,
        reasonCategory: data.reasonCategory,
        sentiment: data.sentiment,
        hardshipFlag: data.hardshipFlag,
    }), nowIso);
    recalculateCaseScoreAndChannel(caseId);
    const updatedCase = db
        .prepare('SELECT risk_score, channel, status, hardship_flag, latest_sentiment FROM cases WHERE id = ?')
        .get(caseId);
    logAudit(db, {
        actorId: req.user.id,
        actorRole: req.user.role,
        action: 'BORROWER_NOTE_CONFIRMED',
        entityType: 'borrower_note',
        entityId: noteId,
        after: {
            caseId,
            language: data.language,
            reasonCategory: data.reasonCategory,
            sentiment: data.sentiment,
            hardshipFlag: data.hardshipFlag,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent') || undefined,
    });
    broadcastEvent('note_recorded', { caseId, noteId, sentiment: data.sentiment });
    res.status(201).json({
        ok: true,
        note: {
            id: noteId,
            verbatim_text: data.verbatimText,
            language: data.language,
            reason_category: data.reasonCategory,
            promised_date: data.promisedDate || null,
            sentiment: data.sentiment,
            hardship_flag: data.hardshipFlag ? 1 : 0,
            confidence: data.confidence,
            created_at: nowIso,
        },
        updatedCase,
    });
});
export default router;

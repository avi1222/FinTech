import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { getConfigValue } from '../db/migrations.js';
import { authenticate, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { logAudit } from '../services/auditService.js';
import {
  applyApprovedProposal,
  computeModelCard,
  generateLearningProposal,
} from '../services/learningService.js';
import { broadcastEvent } from '../services/sseService.js';
import type { ScoringWeightsConfig } from '../types/index.js';

const router = Router();

function formatProposal(r: Record<string, unknown>) {
  return {
    id: r.id,
    status: r.status,
    beforeWeights: JSON.parse(String(r.before_weights_json)),
    afterWeights: JSON.parse(String(r.after_weights_json)),
    explanation: JSON.parse(String(r.explanation_json)),
    impactSummary: JSON.parse(String(r.impact_summary_json)),
    reviewedBy: r.reviewed_by,
    reviewNote: r.review_note,
    createdAt: r.created_at,
    reviewedAt: r.reviewed_at,
  };
}

router.get(
  '/proposals',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const fairnessThreshold = Math.min(
      50,
      Math.max(1, Number(req.query.fairnessThreshold || 15))
    );
    let rows = db
      .prepare('SELECT * FROM model_proposals ORDER BY created_at DESC LIMIT 20')
      .all() as Array<Record<string, unknown>>;

    const hasBacktest =
      rows.length > 0 &&
      Boolean(JSON.parse(String(rows[0].impact_summary_json || '{}')).backtest);

    if (rows.length === 0 || !hasBacktest) {
      generateLearningProposal(db, req.user!);
      rows = db
        .prepare('SELECT * FROM model_proposals ORDER BY created_at DESC LIMIT 20')
        .all() as Array<Record<string, unknown>>;
    }

    const currentWeights = getConfigValue<ScoringWeightsConfig>(db, 'scoring_weights');
    const modelCard = computeModelCard(db, req.user!, fairnessThreshold);
    res.json({
      currentWeights,
      proposals: rows.map(formatProposal),
      modelCard,
    });
  }
);

router.post(
  '/proposals/generate',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const proposal = generateLearningProposal(db, req.user!);
    res.status(201).json({ proposal });
  }
);

router.post(
  '/proposals/:id/approve',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const proposalId = String(req.params.id);
    const reviewNote = String(req.body?.reviewNote || 'Approved after outcome review');
    try {
      const result = applyApprovedProposal(
        db,
        proposalId,
        req.user!.id,
        req.user!.role,
        reviewNote,
        req.ip,
        req.get('user-agent') || undefined
      );
      broadcastEvent('model_updated', { proposalId, ...result });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  }
);

router.post(
  '/proposals/:id/reject',
  authenticate,
  requireRole('L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const proposalId = String(req.params.id);
    const reviewNote = String(req.body?.reviewNote || 'Rejected — keeping current weights');
    const nowIso = new Date().toISOString();

    const existingRow = db
      .prepare('SELECT impact_summary_json FROM model_proposals WHERE id = ?')
      .get(proposalId) as { impact_summary_json: string } | undefined;

    const info = db
      .prepare(
        "UPDATE model_proposals SET status = 'REJECTED', reviewed_by = ?, review_note = ?, reviewed_at = ? WHERE id = ? AND status = 'PENDING'"
      )
      .run(req.user!.id, reviewNote, nowIso, proposalId);

    if (info.changes === 0) {
      res.status(404).json({ error: 'Pending model proposal not found' });
      return;
    }

    const impactSummary = existingRow ? JSON.parse(existingRow.impact_summary_json || '{}') : {};

    logAudit(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'MODEL_WEIGHTS_REJECTED',
      entityType: 'model_proposal',
      entityId: proposalId,
      after: {
        actorName: req.user!.name,
        reviewNote,
        backtestMetrics: impactSummary.backtest || null,
      },
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });

    res.json({ ok: true, status: 'REJECTED' });
  }
);

export default router;

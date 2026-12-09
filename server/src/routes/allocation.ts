import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import {
  assertCaseInScope,
  authenticate,
  requireRole,
  type AuthedRequest,
} from '../middleware/auth.js';
import {
  applyRebalancePlan,
  computeNeedsMoreAgentsCities,
  computeRebalancePlan,
  getAgentSummaries,
} from '../services/allocationService.js';
import { logAudit } from '../services/auditService.js';
import { broadcastEvent } from '../services/sseService.js';
import type { CaseRow, UserRecord } from '../types/index.js';

const router = Router();

router.get(
  '/agents',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const agents = getAgentSummaries(db, req.user!);
    res.json({
      agents,
      needsMoreAgentsCities: computeNeedsMoreAgentsCities(agents),
    });
  }
);

const reassignSchema = z.object({
  caseId: z.string().min(1),
  toAgentId: z.string().min(1),
  reason: z.string().min(3).max(300),
});

router.post(
  '/reassign',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const parsed = reassignSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const db = getDb();
    const { caseId, toAgentId, reason } = parsed.data;
    if (!assertCaseInScope(db, req, res, caseId)) return;

    const targetAgent = db
      .prepare("SELECT * FROM users WHERE id = ? AND role = 'AGENT' AND active = 1")
      .get(toAgentId) as UserRecord | undefined;
    if (!targetAgent) {
      res.status(404).json({ error: 'Target agent not found' });
      return;
    }
    const actor = req.user!;
    if (actor.role === 'L2_MANAGER' && targetAgent.manager_id !== actor.id) {
      res.status(403).json({ error: 'Forbidden: target agent is outside your L2 team' });
      return;
    }
    if (actor.role === 'L1_MANAGER') {
      const states = actor.regionStates.length > 0 ? actor.regionStates : actor.state ? [actor.state] : [];
      if (!targetAgent.state || !states.includes(targetAgent.state)) {
        res.status(403).json({ error: 'Forbidden: target agent is outside your L1 region' });
        return;
      }
    }

    const existing = db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId) as CaseRow;
    const prevAgent = existing.assigned_agent_id
      ? (db.prepare('SELECT name FROM users WHERE id = ?').get(existing.assigned_agent_id) as
          | { name: string }
          | undefined)
      : undefined;

    const nowIso = new Date().toISOString();
    db.prepare('UPDATE cases SET assigned_agent_id = ?, updated_at = ? WHERE id = ?').run(
      toAgentId,
      nowIso,
      caseId
    );

    db.prepare(
      `INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
       VALUES (?, ?, 'CASE_REASSIGNED', ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      caseId,
      req.user!.id,
      `Manually reassigned from ${prevAgent?.name || 'Unassigned'} to ${targetAgent.name} (${reason})`,
      JSON.stringify({ fromAgentId: existing.assigned_agent_id, toAgentId, reason }),
      nowIso
    );

    logAudit(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'MANUAL_CASE_REASSIGN',
      entityType: 'case',
      entityId: caseId,
      before: { assignedAgentId: existing.assigned_agent_id },
      after: { assignedAgentId: toAgentId, reason },
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });

    broadcastEvent('case_reassigned', { caseId, toAgentId });
    res.json({ ok: true, caseId, assignedAgentId: toAgentId, assignedAgentName: targetAgent.name });
  }
);

router.post(
  '/rebalance/preview',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const targetState = typeof req.body?.state === 'string' && req.body.state !== 'ALL' ? req.body.state : undefined;
    const preview = computeRebalancePlan(db, req.user!, targetState);
    res.json(preview);
  }
);

router.post(
  '/rebalance/apply',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const targetState = typeof req.body?.state === 'string' && req.body.state !== 'ALL' ? req.body.state : undefined;
    const preview = computeRebalancePlan(db, req.user!, targetState);
    const appliedMoves = applyRebalancePlan(
      db,
      req.user!,
      preview.moves,
      req.ip,
      req.get('user-agent') || undefined
    );
    broadcastEvent('rebalance_applied', { appliedMoves });
    res.json({
      appliedMoves,
      after: preview.after,
      moves: preview.moves,
      needsMoreAgentsCities: preview.needsMoreAgentsCities,
    });
  }
);

export default router;

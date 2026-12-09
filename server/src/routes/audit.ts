import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { authenticate, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { verifyAuditChain } from '../services/auditService.js';

const router = Router();

router.get(
  '/',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 60)));
    const action = req.query.action ? String(req.query.action) : null;

    const rows = action
      ? db
          .prepare(
            `SELECT a.*, u.name as actor_name
             FROM audit_logs a
             LEFT JOIN users u ON u.id = a.actor_id
             WHERE a.action = ?
             ORDER BY a.seq_no DESC
             LIMIT ?`
          )
          .all(action, limit)
      : db
          .prepare(
            `SELECT a.*, u.name as actor_name
             FROM audit_logs a
             LEFT JOIN users u ON u.id = a.actor_id
             ORDER BY a.seq_no DESC
             LIMIT ?`
          )
          .all(limit);

    const verification = verifyAuditChain(db);
    res.json({ logs: rows, verification });
  }
);

router.post(
  '/verify',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (_req, res) => {
    const db = getDb();
    const verification = verifyAuditChain(db);
    res.json(verification);
  }
);

export default router;

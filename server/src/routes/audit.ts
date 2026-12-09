import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { authenticate, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { verifyAuditChain } from '../services/auditService.js';

const router = Router();

function buildAuditFilter(query: AuthedRequest['query']) {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (query.action && query.action !== 'ALL') {
    conditions.push('a.action = ?');
    params.push(String(query.action));
  }
  if (query.actorId && query.actorId !== 'ALL') {
    conditions.push('a.actor_id = ?');
    params.push(String(query.actorId));
  }
  if (query.caseId) {
    const cid = String(query.caseId).trim();
    conditions.push('(a.entity_id = ? OR a.after_json LIKE ?)');
    params.push(cid, `%${cid}%`);
  }
  if (query.fromDate) {
    conditions.push('a.created_at >= ?');
    params.push(String(query.fromDate));
  }
  if (query.toDate) {
    conditions.push('a.created_at <= ?');
    params.push(`${String(query.toDate)}T23:59:59.999Z`);
  }
  if (query.search) {
    const q = `%${String(query.search).trim()}%`;
    conditions.push(
      '(a.action LIKE ? OR a.entity_id LIKE ? OR a.actor_id LIKE ? OR a.after_json LIKE ?)'
    );
    params.push(q, q, q, q);
  }

  return {
    whereSql: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
}

router.get(
  '/',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(200, Math.max(10, Number(req.query.limit || 50)));
    const offset = (page - 1) * limit;

    const { whereSql, params } = buildAuditFilter(req.query);

    const totalRow = db
      .prepare(`SELECT COUNT(*) as total FROM audit_logs a ${whereSql}`)
      .get(...params) as { total: number };

    const rows = db
      .prepare(
        `SELECT a.*, u.name as actor_name
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         ${whereSql}
         ORDER BY a.seq_no DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    const actions = db
      .prepare('SELECT DISTINCT action FROM audit_logs ORDER BY action ASC')
      .all() as Array<{ action: string }>;

    const verification = verifyAuditChain(db);
    res.json({
      logs: rows,
      pagination: {
        page,
        limit,
        total: totalRow.total,
        totalPages: Math.max(1, Math.ceil(totalRow.total / limit)),
      },
      availableActions: actions.map((a) => a.action),
      verification,
    });
  }
);

router.get(
  '/export.csv',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const { whereSql, params } = buildAuditFilter(req.query);
    const rows = db
      .prepare(
        `SELECT a.seq_no, a.created_at, a.actor_id, a.actor_role, a.action, a.entity_type, a.entity_id, a.prev_hash, a.entry_hash
         FROM audit_logs a
         ${whereSql}
         ORDER BY a.seq_no DESC
         LIMIT 5000`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const escapeCsv = (val: unknown) => {
      const s = String(val ?? '');
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };

    const header = [
      'seq_no',
      'created_at',
      'actor_id',
      'actor_role',
      'action',
      'entity_type',
      'entity_id',
      'prev_hash',
      'entry_hash',
    ].join(',');
    const lines = rows.map((r) =>
      [
        r.seq_no,
        r.created_at,
        r.actor_id,
        r.actor_role,
        r.action,
        r.entity_type,
        r.entity_id,
        r.prev_hash,
        r.entry_hash,
      ]
        .map(escapeCsv)
        .join(',')
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="recoveriq_audit_trail.csv"');
    res.send([header, ...lines].join('\n'));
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

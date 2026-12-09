import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { seedDatabase } from '../db/seed.js';
import { authenticate, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { logAudit } from '../services/auditService.js';
import {
  getClockState,
  getSimulatedDateStr,
  getSimulatedISTHour,
  setClockState,
} from '../services/clockService.js';
import { runPromiseAndSlaSweep } from '../services/ptpService.js';

const router = Router();

router.get('/clock', authenticate, (_req, res) => {
  const db = getDb();
  res.json({
    clockState: getClockState(db),
    simulatedDate: getSimulatedDateStr(db),
    simulatedIstHour: getSimulatedISTHour(db),
  });
});

router.post(
  '/time-machine',
  authenticate,
  requireRole('EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const db = getDb();
    const current = getClockState(db);
    let next = { ...current };

    if (req.body?.reset === true) {
      next = { offsetDays: 0, overrideHour: null };
    } else {
      if (typeof req.body?.advanceDays === 'number') {
        next.offsetDays = Math.max(0, current.offsetDays + Math.round(req.body.advanceDays));
      }
      if (req.body?.overrideHour !== undefined) {
        next.overrideHour =
          req.body.overrideHour === null ? null : Number(req.body.overrideHour);
      }
    }

    setClockState(db, next, req.user!.id);
    const sweep = runPromiseAndSlaSweep(db, req.user!.id);

    logAudit(db, {
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'DEMO_TIME_MACHINE',
      entityType: 'clock_state',
      entityId: 'clock_state',
      before: current,
      after: { clockState: next, sweep },
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });

    res.json({
      clockState: next,
      simulatedDate: getSimulatedDateStr(db),
      simulatedIstHour: getSimulatedISTHour(db),
      sweep,
    });
  }
);

router.post(
  '/tamper-audit',
  authenticate,
  requireRole('EXECUTIVE'),
  (_req, res) => {
    const db = getDb();
    const target = db
      .prepare('SELECT id, seq_no, after_json FROM audit_logs ORDER BY seq_no DESC LIMIT 1')
      .get() as { id: string; seq_no: number; after_json: string | null } | undefined;

    if (!target) {
      res.status(404).json({ error: 'No audit rows available to tamper' });
      return;
    }

    const tamperedPayload = JSON.stringify({
      tamperedDemo: true,
      note: 'Unauthorized silent DB edit without recomputing SHA-256 hash chain',
      originalPreview: target.after_json?.slice(0, 60) || null,
    });

    db.prepare('UPDATE audit_logs SET after_json = ? WHERE id = ?').run(tamperedPayload, target.id);
    res.json({
      ok: true,
      tamperedSeqNo: target.seq_no,
      tamperedId: target.id,
      message: `Modified audit row #${target.seq_no} directly in SQLite without updating hash chain.`,
    });
  }
);

router.post(
  '/reset',
  authenticate,
  requireRole('EXECUTIVE'),
  (_req, res) => {
    const db = getDb();
    const result = seedDatabase(db, { reset: true });
    res.json({
      ok: true,
      message: 'Demo dataset reset cleanly to 3,000 synthetic overdue accounts.',
      ...result,
    });
  }
);

export default router;

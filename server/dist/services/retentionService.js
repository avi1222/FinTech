import { v4 as uuidv4 } from 'uuid';
import { getConfigValue } from '../db/migrations.js';
import { logAudit } from './auditService.js';
import { encryptField } from './cryptoService.js';
export function runRetentionAnonymizationJob(db, actorId, actorRole, options) {
    const cfg = getConfigValue(db, 'retention_config');
    const cutoff = new Date();
    cutoff.setUTCMonth(cutoff.getUTCMonth() - cfg.retentionMonths);
    const cutoffIso = cutoff.toISOString();
    const nowIso = new Date().toISOString();
    const candidates = options?.demoForceClosed
        ? db
            .prepare("SELECT id FROM cases WHERE status = 'PAID' AND anonymized_at IS NULL LIMIT 15")
            .all()
        : db
            .prepare("SELECT id FROM cases WHERE status = 'PAID' AND anonymized_at IS NULL AND closed_at IS NOT NULL AND closed_at < ?")
            .all(cutoffIso);
    const upd = db.prepare(`UPDATE cases
     SET borrower_name = 'ANONYMIZED BORROWER',
         phone_enc = ?,
         phone_last4 = 'XXXX',
         address_enc = ?,
         anonymized_at = ?,
         updated_at = ?
     WHERE id = ?`);
    const tx = db.transaction(() => {
        for (const c of candidates) {
            upd.run(encryptField('ANONYMIZED'), encryptField('ANONYMIZED BY DATA RETENTION POLICY'), nowIso, nowIso, c.id);
        }
    });
    tx();
    const jobId = uuidv4();
    db.prepare(`INSERT INTO retention_job_logs (id, run_by, retention_months, anonymized_count, summary_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`).run(jobId, actorId, cfg.retentionMonths, candidates.length, JSON.stringify({ cutoffIso, demoForceClosed: Boolean(options?.demoForceClosed) }), nowIso);
    logAudit(db, {
        actorId,
        actorRole,
        action: 'DATA_RETENTION_JOB_RUN',
        entityType: 'retention_job',
        entityId: jobId,
        after: { retentionMonths: cfg.retentionMonths, anonymizedCount: candidates.length },
        ipAddress: options?.ipAddress,
        userAgent: options?.userAgent,
    });
    return {
        retentionMonths: cfg.retentionMonths,
        anonymizedCount: candidates.length,
        jobId,
    };
}

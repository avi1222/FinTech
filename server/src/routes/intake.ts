import { parse } from 'csv-parse/sync';
import { Router } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { DEFAULT_CONFIG, getConfigValue } from '../db/migrations.js';
import { CITIES } from '../db/seed.js';
import { authenticate, requireRole, type AuthedRequest } from '../middleware/auth.js';
import { logAudit } from '../services/auditService.js';
import { encryptField, hashAccountNo } from '../services/cryptoService.js';
import {
  computeDpdBucket,
  computeNextBestAction,
  computeOverdueAmount,
  computePriorityScore,
  computeRiskScore,
  decideChannel,
  evaluateDefaultRule,
} from '../services/scoringService.js';
import { broadcastEvent } from '../services/sseService.js';
import type {
  ChannelConfig,
  DefaultRuleConfig,
  LanguageCode,
  LoanType,
  ScoringWeightsConfig,
} from '../types/index.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const intakeRowSchema = z.object({
  account_no: z.string().min(3),
  borrower_name: z.string().min(2),
  phone: z.string().min(6),
  address: z.string().min(3),
  city: z.string().min(2),
  state: z.string().min(2),
  pincode: z.string().min(4),
  loan_type: z.enum(['PERSONAL_LOAN', 'TWO_WHEELER']).default('PERSONAL_LOAN'),
  emi_amount: z.coerce.number().positive(),
  missed_emi_count: z.coerce.number().int().min(0),
  outstanding_amount: z.coerce.number().positive(),
  dpd: z.coerce.number().int().min(0),
  language: z.enum(['en', 'hi', 'mr', 'kn', 'gu', 'ta']).default('en'),
  sms_consent: z.coerce.number().int().min(0).max(1).default(1),
  whatsapp_consent: z.coerce.number().int().min(0).max(1).default(1),
  email_consent: z.coerce.number().int().min(0).max(1).default(1),
  call_consent: z.coerce.number().int().min(0).max(1).default(1),
});

function lookupCityCoords(city: string): { lat: number; lng: number } {
  const match = CITIES.find((c) => c.city.toLowerCase() === city.trim().toLowerCase());
  if (match) {
    return {
      lat: Number((match.lat + (Math.random() - 0.5) * 0.03).toFixed(5)),
      lng: Number((match.lng + (Math.random() - 0.5) * 0.03).toFixed(5)),
    };
  }
  return { lat: 19.076, lng: 72.8777 };
}

function processIntakeRecords(
  records: Array<Record<string, unknown>>,
  filename: string,
  source: 'CSV' | 'API',
  actorId: string,
  actorRole: string
) {
  const db = getDb();
  const defaultRule = getConfigValue<DefaultRuleConfig>(db, 'default_rule') || DEFAULT_CONFIG.default_rule;
  const weights = getConfigValue<ScoringWeightsConfig>(db, 'scoring_weights') || DEFAULT_CONFIG.scoring_weights;
  const channelCfg = getConfigValue<ChannelConfig>(db, 'channel_config') || DEFAULT_CONFIG.channel_config;

  const checkExistingStmt = db.prepare('SELECT id FROM cases WHERE account_no_hash = ?');
  const findAgentStmt = db.prepare(
    `SELECT u.id FROM users u
     LEFT JOIN cases c ON c.assigned_agent_id = u.id AND c.status != 'PAID'
     WHERE u.role = 'AGENT' AND u.active = 1 AND (LOWER(u.city) = LOWER(?) OR LOWER(u.state) = LOWER(?))
     GROUP BY u.id
     ORDER BY CASE WHEN u.pincodes_json LIKE ? THEN 0 ELSE 1 END, COUNT(c.id) ASC
     LIMIT 1`
  );
  const insertCaseStmt = db.prepare(`
    INSERT INTO cases (
      id, account_no_hash, account_no_enc, account_last4, borrower_name,
      phone_enc, phone_last4, address_enc, city, state, pincode, lat, lng,
      loan_type, emi_amount, missed_emi_count, outstanding_amount, original_outstanding,
      dpd, dpd_bucket, is_default, status, language, sms_consent, whatsapp_consent,
      email_consent, call_consent, payment_history_json, risk_score, risk_reasons_json,
      priority_score, overdue_amount, statistical_prob, next_best_action_json,
      channel, channel_reason, hardship_flag, broken_ptp_count, no_contact_count,
      latest_sentiment, assigned_agent_id, is_synthetic, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OVERDUE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, NULL, ?, 1, ?, ?
    )
  `);
  const insertEventStmt = db.prepare(`
    INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
    VALUES (?, ?, 'CASE_INGESTED', ?, ?, ?, ?)
  `);

  const seenInBatch = new Set<string>();
  let loadedCount = 0;
  let duplicateCount = 0;
  let errorCount = 0;
  const duplicates: Array<{ row: number; account_no: string; reason: string }> = [];
  const errors: Array<{ row: number; message: string }> = [];
  const loadedIds: string[] = [];
  const nowIso = new Date().toISOString();

  const runTx = db.transaction(() => {
    records.forEach((raw, i) => {
      const rowNum = i + 1;
      const parsed = intakeRowSchema.safeParse(raw);
      if (!parsed.success) {
        errorCount++;
        errors.push({
          row: rowNum,
          message: parsed.error.issues.map((iss) => `${iss.path.join('.')}: ${iss.message}`).join('; '),
        });
        return;
      }

      const data = parsed.data;
      const accHash = hashAccountNo(data.account_no);

      if (seenInBatch.has(accHash)) {
        duplicateCount++;
        duplicates.push({
          row: rowNum,
          account_no: data.account_no,
          reason: 'Duplicate account_no within uploaded batch',
        });
        return;
      }
      seenInBatch.add(accHash);

      const existing = checkExistingStmt.get(accHash) as { id: string } | undefined;
      if (existing) {
        duplicateCount++;
        duplicates.push({
          row: rowNum,
          account_no: data.account_no,
          reason: `Already exists in system as ${existing.id}`,
        });
        return;
      }

      const coords = lookupCityCoords(data.city);
      const dpdBucket = computeDpdBucket(data.dpd);
      const isDefault = evaluateDefaultRule(data.missed_emi_count, data.dpd, defaultRule) ? 1 : 0;
      const payHistory = [
        { month: 'M-2', paid: data.dpd < 45 },
        { month: 'M-1', paid: false },
      ];
      const scoring = computeRiskScore(
        {
          dpd: data.dpd,
          missedEmiCount: data.missed_emi_count,
          brokenPtpCount: 0,
          noContactCount: 0,
          latestSentiment: null,
          hardshipFlag: false,
          loanType: data.loan_type as LoanType,
          outstandingAmount: data.outstanding_amount,
          emiAmount: data.emi_amount,
          paymentHistory: payHistory,
        },
        weights
      );
      const channelDecision = decideChannel(scoring.score, data.dpd, false, channelCfg);
      const overdueAmount = computeOverdueAmount(
        data.emi_amount,
        data.missed_emi_count,
        data.outstanding_amount
      );
      const hasAnyConsent =
        data.sms_consent === 1 ||
        data.whatsapp_consent === 1 ||
        data.email_consent === 1 ||
        data.call_consent === 1;
      const priority = computePriorityScore({
        riskScore: scoring.score,
        status: 'OVERDUE',
        overdueAmount,
        outstandingAmount: data.outstanding_amount,
        noContactCount: 0,
        hardshipFlag: false,
        hasAnyConsent,
      });
      const nba = computeNextBestAction({
        status: 'OVERDUE',
        channel: channelDecision.channel,
        riskScore: scoring.score,
        priorityScore: priority.priorityScore,
        dpd: data.dpd,
        overdueAmount,
        hardshipFlag: false,
        brokenPtpCount: 0,
        noContactCount: 0,
        latestSentiment: null,
        language: data.language,
      });
      const agentRow = findAgentStmt.get(data.city, data.state, `%${data.pincode}%`) as
        | { id: string }
        | undefined;
      const caseId = `case-${uuidv4().slice(0, 8)}`;

      insertCaseStmt.run(
        caseId,
        accHash,
        encryptField(data.account_no.trim()),
        data.account_no.trim().slice(-4),
        data.borrower_name.trim(),
        encryptField(data.phone.trim()),
        data.phone.trim().slice(-4),
        encryptField(data.address.trim()),
        data.city.trim(),
        data.state.trim(),
        data.pincode.trim(),
        coords.lat,
        coords.lng,
        data.loan_type,
        data.emi_amount,
        data.missed_emi_count,
        data.outstanding_amount,
        data.outstanding_amount,
        data.dpd,
        dpdBucket,
        isDefault,
        data.language as LanguageCode,
        data.sms_consent,
        data.whatsapp_consent,
        data.email_consent,
        data.call_consent,
        JSON.stringify(payHistory),
        scoring.score,
        JSON.stringify(scoring.reasons),
        priority.priorityScore,
        overdueAmount,
        scoring.statisticalProb,
        JSON.stringify(nba),
        channelDecision.channel,
        channelDecision.reason,
        agentRow?.id || null,
        nowIso,
        nowIso
      );

      insertEventStmt.run(
        uuidv4(),
        caseId,
        actorId,
        `Ingested via ${source} (${filename}) — Risk ${scoring.score}, Channel ${channelDecision.channel}`,
        JSON.stringify({ source, filename, riskScore: scoring.score }),
        nowIso
      );

      loadedCount++;
      loadedIds.push(caseId);
    });
  });

  runTx();

  const batchId = uuidv4();
  const report = {
    batchId,
    filename,
    source,
    totalRows: records.length,
    loaded: loadedCount,
    duplicatesSkipped: duplicateCount,
    errorsCount: errorCount,
    duplicates,
    errors,
    loadedCaseIds: loadedIds,
  };

  db.prepare(`
    INSERT INTO intake_batches (
      id, filename, source, uploaded_by, total_rows, loaded_count, duplicate_count, error_count, report_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    batchId,
    filename,
    source,
    actorId,
    records.length,
    loadedCount,
    duplicateCount,
    errorCount,
    JSON.stringify(report),
    nowIso
  );

  logAudit(db, {
    actorId,
    actorRole,
    action: 'CASE_INTAKE_BATCH',
    entityType: 'intake_batch',
    entityId: batchId,
    after: {
      filename,
      source,
      totalRows: records.length,
      loaded: loadedCount,
      duplicatesSkipped: duplicateCount,
      errors: errorCount,
    },
  });

  broadcastEvent('intake_completed', { batchId, loaded: loadedCount, duplicatesSkipped: duplicateCount });
  return report;
}

router.post(
  '/csv',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  upload.single('file'),
  (req: AuthedRequest, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'CSV file is required (field name: file)' });
      return;
    }
    try {
      const content = req.file.buffer.toString('utf8');
      const records = parse(content, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      }) as Array<Record<string, unknown>>;

      const report = processIntakeRecords(
        records,
        req.file.originalname || 'upload.csv',
        'CSV',
        req.user!.id,
        req.user!.role
      );
      res.status(201).json(report);
    } catch (err) {
      res.status(400).json({ error: `Invalid CSV format: ${(err as Error).message}` });
    }
  }
);

router.post(
  '/api',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (req: AuthedRequest, res) => {
    const records = Array.isArray(req.body?.records)
      ? req.body.records
      : Array.isArray(req.body)
        ? req.body
        : [req.body];
    const report = processIntakeRecords(
      records,
      'api-ingestion.json',
      'API',
      req.user!.id,
      req.user!.role
    );
    res.status(201).json(report);
  }
);

router.get(
  '/batches',
  authenticate,
  requireRole('L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'),
  (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM intake_batches ORDER BY created_at DESC LIMIT 25')
      .all() as Array<Record<string, unknown>>;
    res.json({
      batches: rows.map((r) => ({
        ...r,
        report: JSON.parse(String(r.report_json || '{}')),
      })),
    });
  }
);

router.get('/sample-csv', authenticate, (_req, res) => {
  const samplePath = path.resolve(__dirname, '../../../sample-data/overdue_intake_sample.csv');
  if (!fs.existsSync(samplePath)) {
    res.status(404).json({ error: 'Sample CSV not found' });
    return;
  }
  res.download(samplePath, 'overdue_intake_sample.csv');
});

export default router;

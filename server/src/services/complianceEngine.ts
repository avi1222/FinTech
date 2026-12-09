import type Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import { getConfigValue } from '../db/migrations.js';
import type { CaseRow, ComplianceConfig } from '../types/index.js';
import { getSimulatedISTHour, getSimulatedNow } from './clockService.js';

export type ComplianceActionType =
  | 'NUDGE_SMS'
  | 'NUDGE_WHATSAPP'
  | 'NUDGE_EMAIL'
  | 'CALL_LOG'
  | 'VISIT_CHECKIN';

export interface ComplianceEvalInput {
  actionType: ComplianceActionType;
  caseStatus: string;
  channel: string;
  hardshipFlag: boolean;
  consents: {
    sms: boolean;
    whatsapp: boolean;
    email: boolean;
    call: boolean;
  };
  istHour: number;
  weeklyNudgeCount: number;
  harshTone?: boolean;
}

export interface ComplianceEvalResult {
  allowed: boolean;
  ruleCode: string;
  reason: string;
}

/**
 * Pure compliance-as-code policy evaluator.
 * Every outbound action (nudge, call, visit) must pass this gate before execution.
 */
export function evaluateCompliance(
  input: ComplianceEvalInput,
  cfg: ComplianceConfig
): ComplianceEvalResult {
  // 1. Closed case guard
  if (input.caseStatus === 'PAID') {
    return {
      allowed: false,
      ruleCode: 'CLOSED_CASE_GUARD',
      reason: 'Blocked: Case is already PAID and closed to collections outreach.',
    };
  }

  // 2. Dispute hold guard (RBI Fair Practices Code)
  if (cfg.enforceDisputeHold && input.caseStatus === 'DISPUTED') {
    return {
      allowed: false,
      ruleCode: 'DISPUTE_HOLD',
      reason: 'Blocked by DISPUTE_HOLD: All outbound collection actions are frozen until dispute resolution.',
    };
  }

  // 3. RBI permitted contact hours (default 08:00 - 19:00 IST)
  if (input.istHour < cfg.quietHoursStart || input.istHour >= cfg.quietHoursEnd) {
    return {
      allowed: false,
      ruleCode: 'RBI_QUIET_HOURS',
      reason: `Blocked by RBI_QUIET_HOURS: ${String(input.istHour).padStart(2, '0')}:00 IST is outside permitted window (${String(cfg.quietHoursStart).padStart(2, '0')}:00–${String(cfg.quietHoursEnd).padStart(2, '0')}:00 IST).`,
    };
  }

  // 4. Consent guard
  if (cfg.enforceConsent) {
    if (input.actionType === 'NUDGE_SMS' && !input.consents.sms) {
      return {
        allowed: false,
        ruleCode: 'CONSENT_REQUIRED',
        reason: 'Blocked by CONSENT_REQUIRED: Borrower has opted out of SMS outreach.',
      };
    }
    if (input.actionType === 'NUDGE_WHATSAPP' && !input.consents.whatsapp) {
      return {
        allowed: false,
        ruleCode: 'CONSENT_REQUIRED',
        reason: 'Blocked by CONSENT_REQUIRED: Borrower has opted out of WhatsApp outreach.',
      };
    }
    if (input.actionType === 'NUDGE_EMAIL' && !input.consents.email) {
      return {
        allowed: false,
        ruleCode: 'CONSENT_REQUIRED',
        reason: 'Blocked by CONSENT_REQUIRED: Borrower has opted out of Email outreach.',
      };
    }
    if (input.actionType === 'CALL_LOG' && !input.consents.call) {
      return {
        allowed: false,
        ruleCode: 'CONSENT_REQUIRED',
        reason: 'Blocked by CONSENT_REQUIRED: Borrower has opted out of Voice calls.',
      };
    }
  }

  // 5. Weekly frequency cap for digital nudges
  if (input.actionType.startsWith('NUDGE_')) {
    const cap =
      input.channel === 'ASSISTED_RESTRUCTURE' || input.hardshipFlag
        ? cfg.restructureWeeklyCap
        : cfg.weeklyFrequencyCap;
    if (input.weeklyNudgeCount >= cap) {
      return {
        allowed: false,
        ruleCode: 'FREQ_CAP_WEEKLY',
        reason: `Blocked by FREQ_CAP_WEEKLY: ${input.weeklyNudgeCount}/${cap} nudges already sent in rolling 7 days${
          input.hardshipFlag ? ' (soft-touch hardship cap)' : ''
        }.`,
      };
    }
  }

  // 6. Hardship soft-touch fair practice rule
  if (cfg.blockHarshOnHardship && input.hardshipFlag && input.harshTone) {
    return {
      allowed: false,
      ruleCode: 'HARDSHIP_SOFT_TOUCH',
      reason: 'Blocked by HARDSHIP_SOFT_TOUCH: Escalation/firm templates cannot be sent to hardship-flagged cases.',
    };
  }

  return {
    allowed: true,
    ruleCode: 'ALL_CLEAR',
    reason: `Allowed (${String(input.istHour).padStart(2, '0')}:00 IST, consent verified, policy compliant).`,
  };
}

export function checkAndLogCompliance(
  db: Database.Database,
  params: {
    caseRow: CaseRow;
    agentId: string | null;
    actionType: ComplianceActionType;
    simulatedHour?: number | null;
    harshTone?: boolean;
  }
): ComplianceEvalResult {
  const cfg = getConfigValue<ComplianceConfig>(db, 'compliance_config');
  const istHour = getSimulatedISTHour(db, params.simulatedHour);
  const simNow = getSimulatedNow(db);
  const sevenDaysAgo = new Date(simNow.getTime() - 7 * 86400_000).toISOString();

  const countRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM nudges
       WHERE case_id = ? AND created_at >= ?`
    )
    .get(params.caseRow.id, sevenDaysAgo) as { cnt: number };

  const result = evaluateCompliance(
    {
      actionType: params.actionType,
      caseStatus: params.caseRow.status,
      channel: params.caseRow.channel,
      hardshipFlag: params.caseRow.hardship_flag === 1,
      consents: {
        sms: params.caseRow.sms_consent === 1,
        whatsapp: params.caseRow.whatsapp_consent === 1,
        email: params.caseRow.email_consent === 1,
        call: params.caseRow.call_consent === 1,
      },
      istHour,
      weeklyNudgeCount: countRow.cnt,
      harshTone: params.harshTone,
    },
    cfg
  );

  db.prepare(`
    INSERT INTO compliance_logs (
      id, case_id, agent_id, action_type, decision, rule_code, reason, context_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    uuidv4(),
    params.caseRow.id,
    params.agentId,
    params.actionType,
    result.allowed ? 'ALLOWED' : 'BLOCKED',
    result.ruleCode,
    result.reason,
    JSON.stringify({
      istHour,
      weeklyNudgeCount: countRow.cnt,
      caseStatus: params.caseRow.status,
      hardshipFlag: params.caseRow.hardship_flag === 1,
    }),
    new Date().toISOString()
  );

  return result;
}

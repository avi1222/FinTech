import type Database from 'better-sqlite3';
import type {
  ChannelConfig,
  ClockState,
  ComplianceConfig,
  DefaultRuleConfig,
  EconomicsConfig,
  EscalationConfig,
  RetentionConfig,
  ScoringWeightsConfig,
} from '../types/index.js';

export const DEFAULT_CONFIG: {
  default_rule: DefaultRuleConfig;
  scoring_weights: ScoringWeightsConfig;
  channel_config: ChannelConfig;
  compliance_config: ComplianceConfig;
  escalation_config: EscalationConfig;
  economics_config: EconomicsConfig;
  retention_config: RetentionConfig;
  clock_state: ClockState;
} = {
  default_rule: {
    minMissedEmis: 2,
    minDpd: 31,
    operator: 'OR',
  },
  scoring_weights: {
    dpdPerDay: 0.3,
    dpdCap: 28,
    missedEmiWeight: 7.5,
    brokenPtpWeight: 8,
    recentPaymentBonus: -10,
    negativeSentimentWeight: 9,
    hardshipWeight: 5,
    noContactWeight: 3.5,
    twoWheelerOffset: -3,
    statisticalWeight: 12,
  },
  channel_config: {
    fieldRiskThreshold: 58,
    fieldDpdThreshold: 45,
    softTouchOnHardship: true,
  },
  compliance_config: {
    quietHoursStart: 8,
    quietHoursEnd: 19,
    weeklyFrequencyCap: 3,
    restructureWeeklyCap: 1,
    enforceConsent: true,
    enforceDisputeHold: true,
    blockHarshOnHardship: true,
  },
  escalation_config: {
    brokenPtpThreshold: 2,
    disputeSlaHours: 48,
    promiseGraceDays: 2,
  },
  economics_config: {
    agentMonthlyCostInr: 32000,
    travelPerVisitInr: 140,
    callCostInr: 12,
    smsCostInr: 0.25,
    whatsappCostInr: 0.85,
    emailCostInr: 0.05,
    platformOverheadPerCaseInr: 45,
  },
  retention_config: {
    retentionMonths: 24,
  },
  clock_state: {
    offsetDays: 0,
    overrideHour: null,
  },
};

export function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('AGENT','L2_MANAGER','L1_MANAGER','EXECUTIVE')),
      manager_id TEXT,
      state TEXT,
      city TEXT,
      pincodes_json TEXT NOT NULL DEFAULT '[]',
      region_states_json TEXT NOT NULL DEFAULT '[]',
      capacity INTEGER NOT NULL DEFAULT 100,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY,
      account_no_hash TEXT UNIQUE NOT NULL,
      account_no_enc TEXT NOT NULL,
      account_last4 TEXT NOT NULL,
      borrower_name TEXT NOT NULL,
      phone_enc TEXT NOT NULL,
      phone_last4 TEXT NOT NULL,
      address_enc TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      pincode TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      loan_type TEXT NOT NULL CHECK(loan_type IN ('PERSONAL_LOAN','TWO_WHEELER')),
      emi_amount REAL NOT NULL,
      missed_emi_count INTEGER NOT NULL,
      outstanding_amount REAL NOT NULL,
      original_outstanding REAL NOT NULL,
      dpd INTEGER NOT NULL,
      dpd_bucket TEXT NOT NULL CHECK(dpd_bucket IN ('0-30','31-60','61-90','90+')),
      is_default INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL CHECK(status IN ('OVERDUE','PROMISED','PAYMENT_PENDING','PAID','DISPUTED','ESCALATED','RESTRUCTURE')),
      language TEXT NOT NULL DEFAULT 'en',
      sms_consent INTEGER NOT NULL DEFAULT 1,
      whatsapp_consent INTEGER NOT NULL DEFAULT 1,
      email_consent INTEGER NOT NULL DEFAULT 1,
      call_consent INTEGER NOT NULL DEFAULT 1,
      payment_history_json TEXT NOT NULL DEFAULT '[]',
      risk_score INTEGER NOT NULL DEFAULT 0,
      risk_reasons_json TEXT NOT NULL DEFAULT '[]',
      priority_score REAL NOT NULL DEFAULT 0,
      overdue_amount REAL NOT NULL DEFAULT 0,
      statistical_prob REAL NOT NULL DEFAULT 0.5,
      next_best_action_json TEXT NOT NULL DEFAULT '{}',
      channel TEXT NOT NULL CHECK(channel IN ('FIELD','DIGITAL','ASSISTED_RESTRUCTURE')),
      channel_reason TEXT NOT NULL DEFAULT '',
      hardship_flag INTEGER NOT NULL DEFAULT 0,
      broken_ptp_count INTEGER NOT NULL DEFAULT 0,
      no_contact_count INTEGER NOT NULL DEFAULT 0,
      latest_sentiment REAL,
      assigned_agent_id TEXT,
      dispute_reason TEXT,
      dispute_owner_id TEXT,
      dispute_sla_due_at TEXT,
      is_synthetic INTEGER NOT NULL DEFAULT 1,
      anonymized_at TEXT,
      closed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_cases_agent ON cases(assigned_agent_id);
    CREATE INDEX IF NOT EXISTS idx_cases_state ON cases(state);
    CREATE INDEX IF NOT EXISTS idx_cases_city ON cases(city);
    CREATE INDEX IF NOT EXISTS idx_cases_pincode ON cases(pincode);
    CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
    CREATE INDEX IF NOT EXISTS idx_cases_risk ON cases(risk_score DESC);
    CREATE INDEX IF NOT EXISTS idx_cases_bucket ON cases(dpd_bucket);
    CREATE INDEX IF NOT EXISTS idx_cases_channel ON cases(channel);

    CREATE TABLE IF NOT EXISTS intake_batches (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      source TEXT NOT NULL,
      uploaded_by TEXT NOT NULL,
      total_rows INTEGER NOT NULL,
      loaded_count INTEGER NOT NULL,
      duplicate_count INTEGER NOT NULL,
      error_count INTEGER NOT NULL,
      report_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS case_events (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      actor_id TEXT,
      summary TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_case_events_case ON case_events(case_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS borrower_notes (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      verbatim_text TEXT NOT NULL,
      language TEXT NOT NULL,
      reason_category TEXT NOT NULL,
      promised_date TEXT,
      sentiment REAL NOT NULL,
      hardship_flag INTEGER NOT NULL DEFAULT 0,
      confidence REAL NOT NULL,
      extractor_used TEXT NOT NULL,
      confirmed_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_borrower_notes_case ON borrower_notes(case_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS visit_checkins (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      distance_meters REAL NOT NULL,
      flagged_distance INTEGER NOT NULL DEFAULT 0,
      outcome TEXT NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_visits_case ON visit_checkins(case_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS promises (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      promised_amount REAL NOT NULL,
      promised_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('ACTIVE','KEPT','BROKEN')),
      proposed_next_action TEXT,
      escalated_to TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_promises_case ON promises(case_id, status);

    CREATE TABLE IF NOT EXISTS payment_attempts (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      agent_id TEXT,
      amount REAL NOT NULL,
      channel TEXT NOT NULL,
      gateway_order_id TEXT UNIQUE NOT NULL,
      payment_token TEXT NOT NULL,
      idempotency_key TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('INITIATED','PENDING','CAPTURED','FAILED')),
      receipt_no TEXT,
      utr TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payments_case ON payment_attempts(case_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      event_id TEXT UNIQUE NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      signature TEXT NOT NULL,
      verified INTEGER NOT NULL,
      processed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS nudges (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      agent_id TEXT,
      channel TEXT NOT NULL CHECK(channel IN ('SMS','WHATSAPP','EMAIL')),
      language TEXT NOT NULL,
      template_code TEXT NOT NULL,
      message_body TEXT NOT NULL,
      payment_link TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      cost_inr REAL NOT NULL,
      provider_ref TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_nudges_case ON nudges(case_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS compliance_logs (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      agent_id TEXT,
      action_type TEXT NOT NULL,
      decision TEXT NOT NULL CHECK(decision IN ('ALLOWED','BLOCKED')),
      rule_code TEXT NOT NULL,
      reason TEXT NOT NULL,
      context_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_compliance_case ON compliance_logs(case_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      seq_no INTEGER UNIQUE NOT NULL,
      created_at TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      ip_address TEXT,
      user_agent TEXT,
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_seq ON audit_logs(seq_no ASC);

    CREATE TABLE IF NOT EXISTS model_proposals (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL CHECK(status IN ('PENDING','APPROVED','REJECTED')),
      before_weights_json TEXT NOT NULL,
      after_weights_json TEXT NOT NULL,
      explanation_json TEXT NOT NULL,
      impact_summary_json TEXT NOT NULL,
      reviewed_by TEXT,
      review_note TEXT,
      created_at TEXT NOT NULL,
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS retention_job_logs (
      id TEXT PRIMARY KEY,
      run_by TEXT NOT NULL,
      retention_months INTEGER NOT NULL,
      anonymized_count INTEGER NOT NULL,
      summary_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS short_links (
      code TEXT PRIMARY KEY,
      payment_token TEXT NOT NULL,
      case_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_short_links_case ON short_links(case_id);

    CREATE TABLE IF NOT EXISTS nba_overrides (
      id TEXT PRIMARY KEY,
      case_id TEXT NOT NULL,
      recommended_action TEXT NOT NULL,
      chosen_action TEXT NOT NULL,
      decision TEXT NOT NULL CHECK(decision IN ('ACCEPTED','OVERRIDDEN')),
      reason TEXT NOT NULL DEFAULT '',
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_nba_overrides_case ON nba_overrides(case_id, created_at DESC);
  `);

  // Idempotent column migrations for existing databases
  const cols = (db.prepare('PRAGMA table_info(cases)').all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  if (!cols.includes('priority_score')) {
    db.exec('ALTER TABLE cases ADD COLUMN priority_score REAL NOT NULL DEFAULT 0;');
  }
  if (!cols.includes('overdue_amount')) {
    db.exec('ALTER TABLE cases ADD COLUMN overdue_amount REAL NOT NULL DEFAULT 0;');
  }
  if (!cols.includes('statistical_prob')) {
    db.exec('ALTER TABLE cases ADD COLUMN statistical_prob REAL NOT NULL DEFAULT 0.5;');
  }
  if (!cols.includes('next_best_action_json')) {
    db.exec("ALTER TABLE cases ADD COLUMN next_best_action_json TEXT NOT NULL DEFAULT '{}';");
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_cases_priority ON cases(priority_score DESC, risk_score DESC);');

  const upsertConfig = db.prepare(`
    INSERT OR IGNORE INTO system_config (key, value_json, updated_at, updated_by)
    VALUES (?, ?, ?, 'system')
  `);
  const now = new Date().toISOString();
  for (const [key, val] of Object.entries(DEFAULT_CONFIG)) {
    upsertConfig.run(key, JSON.stringify(val), now);
  }
}

export function getConfigValue<T>(db: Database.Database, key: keyof typeof DEFAULT_CONFIG): T {
  const row = db
    .prepare('SELECT value_json FROM system_config WHERE key = ?')
    .get(key) as { value_json: string } | undefined;
  if (!row) {
    return DEFAULT_CONFIG[key] as unknown as T;
  }
  return JSON.parse(row.value_json) as T;
}

export function setConfigValue(
  db: Database.Database,
  key: keyof typeof DEFAULT_CONFIG,
  value: unknown,
  updatedBy: string
): void {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO system_config (key, value_json, updated_at, updated_by)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by
  `).run(key, JSON.stringify(value), now, updatedBy);
}

export type UserRole = 'AGENT' | 'L2_MANAGER' | 'L1_MANAGER' | 'EXECUTIVE';

export type CaseStatus =
  | 'OVERDUE'
  | 'PROMISED'
  | 'PAYMENT_PENDING'
  | 'PAID'
  | 'DISPUTED'
  | 'ESCALATED'
  | 'RESTRUCTURE';

export type DpdBucket = '0-30' | '31-60' | '61-90' | '90+';

export type ChannelType = 'FIELD' | 'DIGITAL' | 'ASSISTED_RESTRUCTURE';

export type LoanType = 'PERSONAL_LOAN' | 'TWO_WHEELER';

export type LanguageCode = 'en' | 'hi' | 'mr' | 'kn' | 'gu' | 'ta';

export interface UserRecord {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  role: UserRole;
  manager_id: string | null;
  state: string | null;
  city: string | null;
  pincodes_json: string;
  region_states_json: string;
  capacity: number;
  active: number;
  created_at: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  managerId: string | null;
  state: string | null;
  city: string | null;
  pincodes: string[];
  regionStates: string[];
  capacity: number;
}

export interface RiskReason {
  code: string;
  delta: number;
  label: string;
}

export interface DefaultRuleConfig {
  minMissedEmis: number;
  minDpd: number;
  operator: 'OR' | 'AND';
}

export interface ScoringWeightsConfig {
  dpdPerDay: number;
  dpdCap: number;
  missedEmiWeight: number;
  brokenPtpWeight: number;
  recentPaymentBonus: number;
  negativeSentimentWeight: number;
  hardshipWeight: number;
  noContactWeight: number;
  twoWheelerOffset: number;
  statisticalWeight: number;
}

export interface ChannelConfig {
  fieldRiskThreshold: number;
  fieldDpdThreshold: number;
  softTouchOnHardship: boolean;
}

export interface ComplianceConfig {
  quietHoursStart: number; // IST 0-23, inclusive start (e.g. 8)
  quietHoursEnd: number;   // IST 0-23, exclusive end (e.g. 19 -> 08:00..18:59 allowed, 19:00+ blocked)
  weeklyFrequencyCap: number;
  restructureWeeklyCap: number;
  enforceConsent: boolean;
  enforceDisputeHold: boolean;
  blockHarshOnHardship: boolean;
}

export interface EscalationConfig {
  brokenPtpThreshold: number;
  disputeSlaHours: number;
  promiseGraceDays: number;
}

export interface EconomicsConfig {
  agentMonthlyCostInr: number;
  travelPerVisitInr: number;
  callCostInr: number;
  smsCostInr: number;
  whatsappCostInr: number;
  emailCostInr: number;
  platformOverheadPerCaseInr: number;
}

export interface RetentionConfig {
  retentionMonths: number;
}

export interface ClockState {
  offsetDays: number;
  overrideHour: number | null;
}

export interface CaseRow {
  id: string;
  account_no_hash: string;
  account_no_enc: string;
  account_last4: string;
  borrower_name: string;
  phone_enc: string;
  phone_last4: string;
  address_enc: string;
  city: string;
  state: string;
  pincode: string;
  lat: number;
  lng: number;
  loan_type: LoanType;
  emi_amount: number;
  missed_emi_count: number;
  outstanding_amount: number;
  original_outstanding: number;
  dpd: number;
  dpd_bucket: DpdBucket;
  is_default: number;
  status: CaseStatus;
  language: LanguageCode;
  sms_consent: number;
  whatsapp_consent: number;
  email_consent: number;
  call_consent: number;
  payment_history_json: string;
  risk_score: number;
  risk_reasons_json: string;
  priority_score: number;
  overdue_amount: number;
  statistical_prob: number;
  next_best_action_json: string;
  channel: ChannelType;
  channel_reason: string;
  hardship_flag: number;
  broken_ptp_count: number;
  no_contact_count: number;
  latest_sentiment: number | null;
  assigned_agent_id: string | null;
  dispute_reason: string | null;
  dispute_owner_id: string | null;
  dispute_sla_due_at: string | null;
  is_synthetic: number;
  anonymized_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export type UserRole = 'AGENT' | 'L2_MANAGER' | 'L1_MANAGER' | 'EXECUTIVE';

export type CaseStatus =
  | 'OVERDUE'
  | 'PROMISED'
  | 'PAYMENT_PENDING'
  | 'PAID'
  | 'DISPUTED'
  | 'ESCALATED'
  | 'RESTRUCTURE';

export type ChannelType = 'FIELD' | 'DIGITAL' | 'ASSISTED_RESTRUCTURE';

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

export interface MaskedCase {
  id: string;
  accountNoMasked: string;
  accountLast4: string;
  borrowerName: string;
  phoneMasked: string;
  addressMasked: string;
  city: string;
  state: string;
  pincode: string;
  lat: number;
  lng: number;
  loanType: 'PERSONAL_LOAN' | 'TWO_WHEELER';
  emiAmount: number;
  missedEmiCount: number;
  overdueAmount: number;
  outstandingAmount: number;
  originalOutstanding: number;
  dpd: number;
  dpdBucket: '0-30' | '31-60' | '61-90' | '90+';
  isDefault: boolean;
  status: CaseStatus;
  language: 'en' | 'hi' | 'mr' | 'kn' | 'gu' | 'ta';
  consents: {
    sms: boolean;
    whatsapp: boolean;
    email: boolean;
    call: boolean;
  };
  paymentHistory: Array<{ month: string; paid: boolean }>;
  riskScore: number;
  riskReasons: RiskReason[];
  priorityScore: number;
  statisticalProb: number;
  nextBestAction?: {
    action: string;
    actionCode: string;
    timing: string;
    confidence: number;
    policyStatus: string;
    reasons: string[];
  };
  channel: ChannelType;
  channelReason: string;
  hardshipFlag: boolean;
  brokenPtpCount: number;
  noContactCount: number;
  latestSentiment: number | null;
  sentimentLabel?: 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE' | null;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  disputeReason: string | null;
  disputeOwnerId: string | null;
  disputeSlaDueAt: string | null;
  isSynthetic: boolean;
  anonymizedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

import bcrypt from 'bcryptjs';
import type Database from 'better-sqlite3';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';
import { computeEntryHash, GENESIS_HASH } from '../services/auditService.js';
import { encryptField, hashAccountNo } from '../services/cryptoService.js';
import {
  computeDpdBucket,
  computeRiskScore,
  decideChannel,
  evaluateDefaultRule,
} from '../services/scoringService.js';
import type { CaseStatus, LanguageCode, LoanType, UserRole } from '../types/index.js';
import { closeDb, getDb } from './connection.js';
import { DEFAULT_CONFIG, runMigrations } from './migrations.js';

interface CitySpec {
  city: string;
  state: string;
  lat: number;
  lng: number;
  pincodes: string[];
  language: LanguageCode;
  l2Group: string;
  weight: number;
}

export const CITIES: CitySpec[] = [
  // Maharashtra (2 L2 teams: Pune+Nashik+Nagpur, Mumbai+Thane)
  {
    city: 'Mumbai',
    state: 'Maharashtra',
    lat: 19.076,
    lng: 72.8777,
    pincodes: ['400001', '400050', '400076', '400093'],
    language: 'mr',
    l2Group: 'l2-mh-mumbai',
    weight: 12,
  },
  {
    city: 'Pune',
    state: 'Maharashtra',
    lat: 18.5204,
    lng: 73.8567,
    pincodes: ['411001', '411038', '411014', '411057'],
    language: 'mr',
    l2Group: 'l2-mh-pune',
    weight: 11,
  },
  {
    city: 'Nagpur',
    state: 'Maharashtra',
    lat: 21.1458,
    lng: 79.0882,
    pincodes: ['440001', '440010', '440022'],
    language: 'mr',
    l2Group: 'l2-mh-pune',
    weight: 6,
  },
  {
    city: 'Nashik',
    state: 'Maharashtra',
    lat: 19.9975,
    lng: 73.7898,
    pincodes: ['422001', '422005', '422009'],
    language: 'mr',
    l2Group: 'l2-mh-pune',
    weight: 5,
  },
  // Karnataka (1 L2 team: Bengaluru + Mysuru)
  {
    city: 'Bengaluru',
    state: 'Karnataka',
    lat: 12.9716,
    lng: 77.5946,
    pincodes: ['560001', '560034', '560066', '560102'],
    language: 'kn',
    l2Group: 'l2-ka-blr',
    weight: 12,
  },
  {
    city: 'Mysuru',
    state: 'Karnataka',
    lat: 12.2958,
    lng: 76.6394,
    pincodes: ['570001', '570009', '570023'],
    language: 'kn',
    l2Group: 'l2-ka-blr',
    weight: 5,
  },
  // Gujarat (1 L2 team: Ahmedabad + Surat)
  {
    city: 'Ahmedabad',
    state: 'Gujarat',
    lat: 23.0225,
    lng: 72.5714,
    pincodes: ['380001', '380015', '380054'],
    language: 'gu',
    l2Group: 'l2-gj-ahm',
    weight: 9,
  },
  {
    city: 'Surat',
    state: 'Gujarat',
    lat: 21.1702,
    lng: 72.8311,
    pincodes: ['395001', '395007', '395009'],
    language: 'gu',
    l2Group: 'l2-gj-ahm',
    weight: 8,
  },
  // Delhi NCR (1 L2 team: New Delhi + Gurugram)
  {
    city: 'New Delhi',
    state: 'Delhi NCR',
    lat: 28.6139,
    lng: 77.209,
    pincodes: ['110001', '110019', '110075', '110092'],
    language: 'hi',
    l2Group: 'l2-dl-ncr',
    weight: 10,
  },
  {
    city: 'Gurugram',
    state: 'Delhi NCR',
    lat: 28.4595,
    lng: 77.0266,
    pincodes: ['122001', '122002', '122018'],
    language: 'hi',
    l2Group: 'l2-dl-ncr',
    weight: 7,
  },
  // Tamil Nadu (1 L2 team: Chennai + Coimbatore)
  {
    city: 'Chennai',
    state: 'Tamil Nadu',
    lat: 13.0827,
    lng: 80.2707,
    pincodes: ['600001', '600020', '600042', '600097'],
    language: 'ta',
    l2Group: 'l2-tn-chn',
    weight: 9,
  },
  {
    city: 'Coimbatore',
    state: 'Tamil Nadu',
    lat: 11.0168,
    lng: 76.9558,
    pincodes: ['641001', '641012', '641035'],
    language: 'ta',
    l2Group: 'l2-tn-chn',
    weight: 6,
  },
];

const FIRST_NAMES = [
  'Aarav', 'Vivaan', 'Aditya', 'Rohan', 'Siddharth', 'Karan', 'Vikram', 'Nikhil',
  'Pranav', 'Rajesh', 'Suresh', 'Mahesh', 'Deepak', 'Anil', 'Manoj', 'Santosh',
  'Priya', 'Ananya', 'Sneha', 'Kavita', 'Pooja', 'Neha', 'Meera', 'Divya',
  'Ritu', 'Sunita', 'Lakshmi', 'Shruti', 'Swati', 'Aishwarya', 'Harsh', 'Yash',
  'Omkar', 'Tejas', 'Gaurav', 'Abhishek', 'Tushar', 'Arjun', 'Karthik', 'Venkat',
];

const LAST_NAMES = [
  'Sharma', 'Patel', 'Deshmukh', 'Kulkarni', 'Joshi', 'Nair', 'Reddy', 'Iyer',
  'Verma', 'Gupta', 'Singh', 'Mehta', 'Shah', 'Choudhary', 'Rao', 'Pillai',
  'Bhatt', 'Kamble', 'Pawar', 'Gowda', 'Menon', 'Subramanian', 'Agarwal', 'Malhotra',
];

const STREET_LOCALITIES = [
  'MG Road', 'Station Road', 'Nehru Nagar', 'Gandhi Chowk', 'Ring Road',
  'Patel Colony', 'Shastri Nagar', 'Civil Lines', 'Indira Enclave', 'Link Road',
];

// Deterministic PRNG (Mulberry32) so seeded data is reproducible
function createRng(seed = 202605) {
  let a = seed;
  return function next(): number {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SAMPLE_NOTES: Array<{
  lang: LanguageCode;
  text: string;
  reason: string;
  sentiment: number;
  hardship: number;
}> = [
  {
    lang: 'hi',
    text: 'मेरी नौकरी चली गई है, अगले हफ्ते तक कुछ पैसे जमा कर दूंगा',
    reason: 'JOB_LOSS',
    sentiment: -0.65,
    hardship: 1,
  },
  {
    lang: 'hi',
    text: 'अस्पताल में पिताजी का इलाज चल रहा है, थोड़ा समय दीजिए',
    reason: 'MEDICAL',
    sentiment: -0.7,
    hardship: 1,
  },
  {
    lang: 'hi',
    text: 'दुकान में बिक्री कम है, शुक्रवार को किस्त भर दूंगा',
    reason: 'BUSINESS_SLOWDOWN',
    sentiment: -0.25,
    hardship: 0,
  },
  {
    lang: 'hi',
    text: 'भूल गया था, आज शाम UPI से EMI भर रहा हूँ',
    reason: 'FORGOT',
    sentiment: 0.45,
    hardship: 0,
  },
  {
    lang: 'mr',
    text: 'माझी नोकरी गेली आहे, पुढच्या आठवड्यात हप्ता भरतो',
    reason: 'JOB_LOSS',
    sentiment: -0.6,
    hardship: 1,
  },
  {
    lang: 'mr',
    text: 'दवाखान्याचा खर्च आला आहे, कृपया थोडी मुदत द्या',
    reason: 'MEDICAL',
    sentiment: -0.65,
    hardship: 1,
  },
  {
    lang: 'mr',
    text: 'उद्या सकाळी पेमेंट लिंकवरून पैसे पाठवतो',
    reason: 'COOPERATIVE_COMMITMENT',
    sentiment: 0.55,
    hardship: 0,
  },
  {
    lang: 'en',
    text: 'Lost my factory shift last month, requesting 2 week restructure',
    reason: 'JOB_LOSS',
    sentiment: -0.6,
    hardship: 1,
  },
  {
    lang: 'en',
    text: 'Extra late fee was charged wrongly, raising billing dispute',
    reason: 'DISPUTE',
    sentiment: -0.5,
    hardship: 0,
  },
  {
    lang: 'en',
    text: 'Salary credited tomorrow, will clear overdue EMI via UPI',
    reason: 'COOPERATIVE_COMMITMENT',
    sentiment: 0.6,
    hardship: 0,
  },
  {
    lang: 'kn',
    text: 'Vyapara kammi ide, next Friday EMI kattuthene',
    reason: 'BUSINESS_SLOWDOWN',
    sentiment: -0.2,
    hardship: 0,
  },
  {
    lang: 'gu',
    text: 'Dhandha ma mandi che, aavta week ma EMI bhari dais',
    reason: 'BUSINESS_SLOWDOWN',
    sentiment: -0.25,
    hardship: 0,
  },
  {
    lang: 'ta',
    text: 'Salary delayed by 4 days, will pay through link this week',
    reason: 'COOPERATIVE_COMMITMENT',
    sentiment: 0.35,
    hardship: 0,
  },
];

export function seedDatabase(db: Database.Database, options?: { reset?: boolean }): {
  users: number;
  cases: number;
} {
  const existingCount = (db.prepare('SELECT COUNT(*) as c FROM cases').get() as { c: number }).c;
  if (existingCount > 0 && !options?.reset) {
    const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    return { users: userCount, cases: existingCount };
  }

  const rng = createRng(20260512);
  const randInt = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min;
  const pick = <T>(arr: T[]): T => arr[Math.floor(rng() * arr.length)];

  const passwordHash = bcrypt.hashSync('RecoverIQ@2026', 6);
  const now = new Date();
  const nowIso = now.toISOString();

  // Clear existing data when resetting
  if (options?.reset) {
    db.exec(`
      DELETE FROM idempotency_keys;
      DELETE FROM retention_job_logs;
      DELETE FROM model_proposals;
      DELETE FROM audit_logs;
      DELETE FROM compliance_logs;
      DELETE FROM nudges;
      DELETE FROM webhook_events;
      DELETE FROM payment_attempts;
      DELETE FROM promises;
      DELETE FROM visit_checkins;
      DELETE FROM borrower_notes;
      DELETE FROM case_events;
      DELETE FROM intake_batches;
      DELETE FROM cases;
      DELETE FROM users;
      DELETE FROM system_config;
    `);
    runMigrations(db);
  }

  // 1. Seed Users: 1 Executive, 2 L1 Managers, 6 L2 Managers, 40 Agents = 49 users
  interface SeedUser {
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

  const users: SeedUser[] = [
    {
      id: 'exec-1',
      email: 'exec@recoveriq.in',
      name: 'Vikramaditya Rao (CRO)',
      role: 'EXECUTIVE',
      managerId: null,
      state: null,
      city: null,
      pincodes: [],
      regionStates: ['Maharashtra', 'Karnataka', 'Gujarat', 'Delhi NCR', 'Tamil Nadu'],
      capacity: 0,
    },
    {
      id: 'l1-west-north',
      email: 'l1.west@recoveriq.in',
      name: 'Meenakshi Deshpande (L1 West & North)',
      role: 'L1_MANAGER',
      managerId: 'exec-1',
      state: 'Maharashtra',
      city: 'Mumbai',
      pincodes: [],
      regionStates: ['Maharashtra', 'Gujarat', 'Delhi NCR'],
      capacity: 0,
    },
    {
      id: 'l1-south',
      email: 'l1.south@recoveriq.in',
      name: 'Subramanian Iyer (L1 South)',
      role: 'L1_MANAGER',
      managerId: 'exec-1',
      state: 'Karnataka',
      city: 'Bengaluru',
      pincodes: [],
      regionStates: ['Karnataka', 'Tamil Nadu'],
      capacity: 0,
    },
    // 6 L2 Managers
    {
      id: 'l2-mh-mumbai',
      email: 'l2.mumbai@recoveriq.in',
      name: 'Siddharth Kulkarni (L2 Mumbai)',
      role: 'L2_MANAGER',
      managerId: 'l1-west-north',
      state: 'Maharashtra',
      city: 'Mumbai',
      pincodes: ['400001', '400050', '400076', '400093'],
      regionStates: ['Maharashtra'],
      capacity: 0,
    },
    {
      id: 'l2-mh-pune',
      email: 'l2.pune@recoveriq.in',
      name: 'Priya Joshi (L2 Pune & Rest MH)',
      role: 'L2_MANAGER',
      managerId: 'l1-west-north',
      state: 'Maharashtra',
      city: 'Pune',
      pincodes: ['411001', '411038', '411014', '411057', '440001', '422001'],
      regionStates: ['Maharashtra'],
      capacity: 0,
    },
    {
      id: 'l2-ka-blr',
      email: 'l2.bengaluru@recoveriq.in',
      name: 'Karthik Gowda (L2 Karnataka)',
      role: 'L2_MANAGER',
      managerId: 'l1-south',
      state: 'Karnataka',
      city: 'Bengaluru',
      pincodes: ['560001', '560034', '560066', '560102', '570001'],
      regionStates: ['Karnataka'],
      capacity: 0,
    },
    {
      id: 'l2-gj-ahm',
      email: 'l2.gujarat@recoveriq.in',
      name: 'Nidhi Patel (L2 Gujarat)',
      role: 'L2_MANAGER',
      managerId: 'l1-west-north',
      state: 'Gujarat',
      city: 'Ahmedabad',
      pincodes: ['380001', '380015', '380054', '395001'],
      regionStates: ['Gujarat'],
      capacity: 0,
    },
    {
      id: 'l2-dl-ncr',
      email: 'l2.delhi@recoveriq.in',
      name: 'Anurag Verma (L2 Delhi NCR)',
      role: 'L2_MANAGER',
      managerId: 'l1-west-north',
      state: 'Delhi NCR',
      city: 'New Delhi',
      pincodes: ['110001', '110019', '110075', '122001'],
      regionStates: ['Delhi NCR'],
      capacity: 0,
    },
    {
      id: 'l2-tn-chn',
      email: 'l2.chennai@recoveriq.in',
      name: 'Divya Natarajan (L2 Tamil Nadu)',
      role: 'L2_MANAGER',
      managerId: 'l1-south',
      state: 'Tamil Nadu',
      city: 'Chennai',
      pincodes: ['600001', '600020', '600042', '641001'],
      regionStates: ['Tamil Nadu'],
      capacity: 0,
    },
  ];

  // 40 Agents distributed across the 12 cities
  const agentCountsByCity: Array<{ city: CitySpec; count: number; prefix: string }> = [
    { city: CITIES[0], count: 5, prefix: 'mumbai' },
    { city: CITIES[1], count: 4, prefix: 'pune' },
    { city: CITIES[2], count: 3, prefix: 'nagpur' },
    { city: CITIES[3], count: 2, prefix: 'nashik' },
    { city: CITIES[4], count: 5, prefix: 'blr' },
    { city: CITIES[5], count: 2, prefix: 'mys' },
    { city: CITIES[6], count: 4, prefix: 'ahm' },
    { city: CITIES[7], count: 3, prefix: 'srt' },
    { city: CITIES[8], count: 4, prefix: 'del' },
    { city: CITIES[9], count: 2, prefix: 'ggn' },
    { city: CITIES[10], count: 4, prefix: 'chn' },
    { city: CITIES[11], count: 2, prefix: 'cbe' },
  ]; // total = 40 agents

  const agentsByCity = new Map<string, SeedUser[]>();
  let agentSeq = 1;
  for (const spec of agentCountsByCity) {
    const cityAgents: SeedUser[] = [];
    for (let i = 1; i <= spec.count; i++) {
      const id = `agent-${spec.prefix}-${i}`;
      const email = `agent.${spec.prefix}${i}@recoveriq.in`;
      const name = `${FIRST_NAMES[(agentSeq * 3) % FIRST_NAMES.length]} ${
        LAST_NAMES[(agentSeq * 5) % LAST_NAMES.length]
      } (${spec.city.city} #${i})`;
      const u: SeedUser = {
        id,
        email,
        name,
        role: 'AGENT',
        managerId: spec.city.l2Group,
        state: spec.city.state,
        city: spec.city.city,
        pincodes: spec.city.pincodes,
        regionStates: [spec.city.state],
        capacity: 95,
      };
      users.push(u);
      cityAgents.push(u);
      agentSeq++;
    }
    agentsByCity.set(spec.city.city, cityAgents);
  }

  const insertUser = db.prepare(`
    INSERT INTO users (
      id, email, password_hash, name, role, manager_id, state, city,
      pincodes_json, region_states_json, capacity, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  const insertCase = db.prepare(`
    INSERT INTO cases (
      id, account_no_hash, account_no_enc, account_last4, borrower_name,
      phone_enc, phone_last4, address_enc, city, state, pincode, lat, lng,
      loan_type, emi_amount, missed_emi_count, outstanding_amount, original_outstanding,
      dpd, dpd_bucket, is_default, status, language, sms_consent, whatsapp_consent,
      email_consent, call_consent, payment_history_json, risk_score, risk_reasons_json,
      channel, channel_reason, hardship_flag, broken_ptp_count, no_contact_count,
      latest_sentiment, assigned_agent_id, dispute_reason, dispute_owner_id, dispute_sla_due_at,
      is_synthetic, anonymized_at, closed_at, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?
    )
  `);

  const insertEvent = db.prepare(`
    INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const insertNote = db.prepare(`
    INSERT INTO borrower_notes (
      id, case_id, agent_id, verbatim_text, language, reason_category,
      promised_date, sentiment, hardship_flag, confidence, extractor_used, confirmed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertVisit = db.prepare(`
    INSERT INTO visit_checkins (
      id, case_id, agent_id, lat, lng, distance_meters, flagged_distance, outcome, remarks, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertPromise = db.prepare(`
    INSERT INTO promises (
      id, case_id, agent_id, promised_amount, promised_date, status,
      proposed_next_action, escalated_to, created_at, resolved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertPayment = db.prepare(`
    INSERT INTO payment_attempts (
      id, case_id, agent_id, amount, channel, gateway_order_id, payment_token,
      idempotency_key, status, receipt_no, utr, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertWebhook = db.prepare(`
    INSERT INTO webhook_events (id, event_id, event_type, payload_json, signature, verified, processed_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `);

  const insertNudge = db.prepare(`
    INSERT INTO nudges (
      id, case_id, agent_id, channel, language, template_code, message_body,
      payment_link, delivery_status, cost_inr, provider_ref, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertCompliance = db.prepare(`
    INSERT INTO compliance_logs (
      id, case_id, agent_id, action_type, decision, rule_code, reason, context_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertAudit = db.prepare(`
    INSERT INTO audit_logs (
      id, seq_no, created_at, actor_id, actor_role, action, entity_type, entity_id,
      before_json, after_json, ip_address, user_agent, prev_hash, entry_hash
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Weighted city picker
  const totalWeight = CITIES.reduce((s, c) => s + c.weight, 0);
  const pickCity = (): CitySpec => {
    let r = rng() * totalWeight;
    for (const c of CITIES) {
      r -= c.weight;
      if (r <= 0) return c;
    }
    return CITIES[0];
  };

  let auditSeq = 1;
  let prevHash = GENESIS_HASH;
  const appendAuditSeed = (
    actorId: string,
    actorRole: string,
    action: string,
    entityType: string,
    entityId: string,
    after: unknown,
    ts: string
  ) => {
    const id = uuidv4();
    const afterJson = JSON.stringify(after);
    const row = {
      id,
      seq_no: auditSeq++,
      created_at: ts,
      actor_id: actorId,
      actor_role: actorRole,
      action,
      entity_type: entityType,
      entity_id: entityId,
      before_json: null,
      after_json: afterJson,
      ip_address: '127.0.0.1',
      user_agent: 'RecoverIQ-Seed/1.0',
      prev_hash: prevHash,
    };
    const entry_hash = computeEntryHash(row);
    insertAudit.run(
      row.id,
      row.seq_no,
      row.created_at,
      row.actor_id,
      row.actor_role,
      row.action,
      row.entity_type,
      row.entity_id,
      row.before_json,
      row.after_json,
      row.ip_address,
      row.user_agent,
      row.prev_hash,
      entry_hash
    );
    prevHash = entry_hash;
  };

  const runSeedTx = db.transaction(() => {
    for (const u of users) {
      insertUser.run(
        u.id,
        u.email,
        passwordHash,
        u.name,
        u.role,
        u.managerId,
        u.state,
        u.city,
        JSON.stringify(u.pincodes),
        JSON.stringify(u.regionStates),
        u.capacity,
        nowIso
      );
    }

    const totalCases = 3000;
    const agentLoads = new Map<string, number>();

    for (let idx = 1; idx <= totalCases; idx++) {
      const citySpec = pickCity();
      const cityAgents = agentsByCity.get(citySpec.city)!;
      // Pick agent in city with lowest current load (balanced pin-code cluster assignment)
      const agent = cityAgents.reduce((best, cand) => {
        const lBest = agentLoads.get(best.id) || 0;
        const lCand = agentLoads.get(cand.id) || 0;
        return lCand < lBest ? cand : best;
      }, cityAgents[0]);
      agentLoads.set(agent.id, (agentLoads.get(agent.id) || 0) + 1);

      const loanType: LoanType = rng() < 0.62 ? 'PERSONAL_LOAN' : 'TWO_WHEELER';
      const prefix = loanType === 'PERSONAL_LOAN' ? 'PL' : 'TW';
      const accountNo = `RIQ-${prefix}-${String(idx).padStart(6, '0')}`;
      const accountLast4 = accountNo.slice(-4);
      const accountHash = hashAccountNo(accountNo);

      const borrowerName = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
      const phone = `9${randInt(100000000, 999999999)}`;
      const phoneLast4 = phone.slice(-4);
      const pincode = pick(citySpec.pincodes);
      const address = `${randInt(11, 480)}, ${pick(STREET_LOCALITIES)}, ${citySpec.city}, ${citySpec.state} - ${pincode}`;

      // Realistic jitter (~3km radius) around city coordinates
      const lat = Number((citySpec.lat + (rng() - 0.5) * 0.06).toFixed(5));
      const lng = Number((citySpec.lng + (rng() - 0.5) * 0.06).toFixed(5));

      const emiAmount =
        loanType === 'PERSONAL_LOAN' ? randInt(4, 24) * 1000 : randInt(2, 7) * 500;
      const dpdRoll = rng();
      const dpd =
        dpdRoll < 0.34
          ? randInt(5, 30)
          : dpdRoll < 0.68
            ? randInt(31, 60)
            : dpdRoll < 0.88
              ? randInt(61, 90)
              : randInt(91, 145);
      const dpdBucket = computeDpdBucket(dpd);
      const missedEmiCount = Math.max(1, Math.min(6, Math.ceil(dpd / 28)));
      const originalOutstanding = emiAmount * (missedEmiCount + randInt(2, 10));

      // Realistic status mix
      const statusRoll = rng();
      let status: CaseStatus = 'OVERDUE';
      if (statusRoll < 0.14) status = 'PAID';
      else if (statusRoll < 0.28) status = 'PROMISED';
      else if (statusRoll < 0.33) status = 'PAYMENT_PENDING';
      else if (statusRoll < 0.37) status = 'DISPUTED';
      else if (statusRoll < 0.43) status = 'ESCALATED';
      else if (statusRoll < 0.48) status = 'RESTRUCTURE';

      const outstandingAmount = status === 'PAID' ? 0 : originalOutstanding;
      const brokenPtpCount =
        status === 'ESCALATED' ? randInt(2, 3) : rng() < 0.22 ? randInt(1, 2) : 0;
      const noContactCount = rng() < 0.25 ? randInt(1, 3) : 0;

      const lang: LanguageCode = rng() < 0.65 ? citySpec.language : 'en';
      const smsConsent = rng() < 0.94 ? 1 : 0;
      const waConsent = rng() < 0.9 ? 1 : 0;
      const emailConsent = rng() < 0.85 ? 1 : 0;
      const callConsent = rng() < 0.95 ? 1 : 0;

      const payHistory = [
        { month: 'M-3', paid: rng() < 0.7 },
        { month: 'M-2', paid: rng() < 0.45 },
        { month: 'M-1', paid: status === 'PAID' || rng() < 0.22 },
      ];

      // Add sample note on ~18% of cases (always on first 60 cases for rich UI)
      let latestSentiment: number | null = null;
      let hardshipFlag = status === 'RESTRUCTURE' ? 1 : 0;
      const hasSeedNote = idx <= 60 || rng() < 0.16;
      const chosenNote = hasSeedNote ? SAMPLE_NOTES[(idx + Math.floor(rng() * 5)) % SAMPLE_NOTES.length] : null;
      if (chosenNote) {
        latestSentiment = chosenNote.sentiment;
        if (chosenNote.hardship) hardshipFlag = 1;
      }

      const scoring = computeRiskScore(
        {
          dpd,
          missedEmiCount,
          brokenPtpCount,
          noContactCount,
          latestSentiment,
          hardshipFlag: hardshipFlag === 1,
          loanType,
          outstandingAmount: originalOutstanding,
          emiAmount,
          paymentHistory: payHistory,
        },
        DEFAULT_CONFIG.scoring_weights
      );

      const channelDecision = decideChannel(
        scoring.score,
        dpd,
        hardshipFlag === 1,
        DEFAULT_CONFIG.channel_config
      );

      const isDefault = evaluateDefaultRule(
        missedEmiCount,
        dpd,
        DEFAULT_CONFIG.default_rule
      )
        ? 1
        : 0;

      const caseId = `case-${String(idx).padStart(4, '0')}`;
      const daysAgo = randInt(1, 25);
      const createdTs = new Date(now.getTime() - daysAgo * 86400_000).toISOString();
      const closedTs = status === 'PAID' ? new Date(now.getTime() - randInt(0, 6) * 86400_000).toISOString() : null;
      const disputeReason = status === 'DISPUTED' ? 'Excess penal interest disputed by borrower' : null;
      const disputeOwner = status === 'DISPUTED' ? agent.managerId : null;
      const disputeSla =
        status === 'DISPUTED'
          ? new Date(now.getTime() + randInt(6, 42) * 3600_000).toISOString()
          : null;

      insertCase.run(
        caseId,
        accountHash,
        encryptField(accountNo),
        accountLast4,
        borrowerName,
        encryptField(phone),
        phoneLast4,
        encryptField(address),
        citySpec.city,
        citySpec.state,
        pincode,
        lat,
        lng,
        loanType,
        emiAmount,
        missedEmiCount,
        outstandingAmount,
        originalOutstanding,
        dpd,
        dpdBucket,
        isDefault,
        status,
        lang,
        smsConsent,
        waConsent,
        emailConsent,
        callConsent,
        JSON.stringify(payHistory),
        scoring.score,
        JSON.stringify(scoring.reasons),
        channelDecision.channel,
        channelDecision.reason,
        hardshipFlag,
        brokenPtpCount,
        noContactCount,
        latestSentiment,
        agent.id,
        disputeReason,
        disputeOwner,
        disputeSla,
        closedTs,
        createdTs,
        nowIso
      );

      if (chosenNote) {
        const noteTs = new Date(now.getTime() - randInt(1, 10) * 86400_000).toISOString();
        insertNote.run(
          uuidv4(),
          caseId,
          agent.id,
          chosenNote.text,
          chosenNote.lang,
          chosenNote.reason,
          null,
          chosenNote.sentiment,
          chosenNote.hardship,
          0.89,
          'multilingual-lexicon-v1',
          noteTs,
          noteTs
        );
        insertEvent.run(
          uuidv4(),
          caseId,
          'BORROWER_NOTE',
          agent.id,
          `Recorded ${chosenNote.lang.toUpperCase()} note (${chosenNote.reason}, sentiment ${chosenNote.sentiment})`,
          JSON.stringify({ reason: chosenNote.reason, sentiment: chosenNote.sentiment }),
          noteTs
        );
      }

      // Seed active promises for PROMISED cases (due soon so Time Machine demonstrates live breaks!)
      if (status === 'PROMISED') {
        const dueOffsetDays = idx % 3 === 0 ? 2 : idx % 3 === 1 ? 4 : -1;
        const pDate = new Date(now.getTime() + dueOffsetDays * 86400_000)
          .toISOString()
          .slice(0, 10);
        insertPromise.run(
          uuidv4(),
          caseId,
          agent.id,
          emiAmount,
          pDate,
          'ACTIVE',
          null,
          null,
          createdTs,
          null
        );
        insertEvent.run(
          uuidv4(),
          caseId,
          'PROMISE_CREATED',
          agent.id,
          `Promise to pay ₹${emiAmount.toLocaleString('en-IN')} by ${pDate}`,
          JSON.stringify({ amount: emiAmount, date: pDate }),
          createdTs
        );
      } else if (brokenPtpCount > 0 && idx <= 500) {
        const pastDate = new Date(now.getTime() - 4 * 86400_000).toISOString().slice(0, 10);
        insertPromise.run(
          uuidv4(),
          caseId,
          agent.id,
          emiAmount,
          pastDate,
          'BROKEN',
          'Schedule field follow-up or soft restructure offer',
          status === 'ESCALATED' ? agent.managerId : null,
          createdTs,
          nowIso
        );
      }

      // Seed verified webhook payments for PAID cases
      if (status === 'PAID') {
        const orderId = `order_seed_${idx}`;
        const evtId = `evt_seed_${idx}`;
        const receiptNo = `RCPT-2026-${String(idx).padStart(5, '0')}`;
        const utr = `UTR${randInt(100000000, 999999999)}`;
        const payTs = closedTs || nowIso;
        insertPayment.run(
          uuidv4(),
          caseId,
          agent.id,
          originalOutstanding,
          rng() < 0.6 ? 'DIGITAL_UPI' : 'AGENT_SPOT',
          orderId,
          `tok_seed_${idx}`,
          `idem_seed_${idx}`,
          'CAPTURED',
          receiptNo,
          utr,
          payTs,
          payTs
        );
        const payload = JSON.stringify({
          event_id: evtId,
          event: 'payment.captured',
          order_id: orderId,
          case_id: caseId,
          amount: originalOutstanding,
          utr,
        });
        const sig = crypto
          .createHmac('sha256', config.gatewayWebhookSecret)
          .update(payload)
          .digest('hex');
        insertWebhook.run(uuidv4(), evtId, 'payment.captured', payload, sig, payTs);
        insertEvent.run(
          uuidv4(),
          caseId,
          'PAYMENT_CAPTURED',
          agent.id,
          `Verified payment of ₹${originalOutstanding.toLocaleString('en-IN')} (Receipt ${receiptNo})`,
          JSON.stringify({ receiptNo, utr }),
          payTs
        );
      } else if (status === 'PAYMENT_PENDING') {
        insertPayment.run(
          uuidv4(),
          caseId,
          agent.id,
          emiAmount,
          'AGENT_SPOT',
          `order_pend_${idx}`,
          `tok_pend_${idx}`,
          `idem_pend_${idx}`,
          'PENDING',
          null,
          null,
          nowIso,
          nowIso
        );
      }

      // Seed field visit check-ins (for map & cost-per-recovery)
      if (idx <= 160 && channelDecision.channel === 'FIELD') {
        const flagged = idx % 9 === 0 ? 1 : 0;
        const vLat = flagged ? lat + 0.012 : lat + (rng() - 0.5) * 0.002;
        const vLng = flagged ? lng + 0.012 : lng + (rng() - 0.5) * 0.002;
        const dist = flagged ? randInt(720, 1850) : randInt(25, 290);
        const visitTs = new Date(now.getTime() - randInt(0, 72) * 3600_000).toISOString();
        insertVisit.run(
          uuidv4(),
          caseId,
          agent.id,
          vLat,
          vLng,
          dist,
          flagged,
          status === 'PAID' ? 'COLLECTED' : 'MET_BORROWER',
          flagged ? 'Parked near main junction due to narrow lane' : 'Visited borrower residence',
          visitTs
        );
      }

      // Seed nudges (for digital cost & compliance tracking)
      if (idx <= 450) {
        const ch = rng() < 0.55 ? 'WHATSAPP' : rng() < 0.85 ? 'SMS' : 'EMAIL';
        const cost = ch === 'WHATSAPP' ? 0.85 : ch === 'SMS' ? 0.25 : 0.05;
        const nudgeTs = new Date(now.getTime() - randInt(1, 5) * 86400_000).toISOString();
        insertNudge.run(
          uuidv4(),
          caseId,
          agent.id,
          ch,
          lang,
          'REMINDER_SOFT',
          `Reminder: EMI of ₹${emiAmount.toLocaleString('en-IN')} overdue for ${accountLast4}.`,
          `http://localhost:5173/pay/demo-${caseId}`,
          'DELIVERED',
          cost,
          `msg_${idx}`,
          nudgeTs
        );
        insertCompliance.run(
          uuidv4(),
          caseId,
          agent.id,
          `NUDGE_${ch}`,
          'ALLOWED',
          'ALL_CLEAR',
          'All policy checks passed (window 08:00-19:00 IST, consent verified, under cap)',
          JSON.stringify({ hour: 11, weeklyCount: 1 }),
          nudgeTs
        );
      }

      // Seed a few blocked compliance examples for rich compliance dashboard
      if (idx <= 28) {
        const blockedRule =
          idx % 3 === 0 ? 'RBI_QUIET_HOURS' : idx % 3 === 1 ? 'FREQ_CAP_WEEKLY' : 'DISPUTE_HOLD';
        const blockedReason =
          blockedRule === 'RBI_QUIET_HOURS'
            ? 'Blocked: 21:15 IST is outside RBI permitted window (08:00–19:00 IST)'
            : blockedRule === 'FREQ_CAP_WEEKLY'
              ? 'Blocked: 3/3 weekly nudges already sent in rolling 7 days'
              : 'Blocked: Case is under active DISPUTE_HOLD';
        insertCompliance.run(
          uuidv4(),
          caseId,
          agent.id,
          'NUDGE_WHATSAPP',
          'BLOCKED',
          blockedRule,
          blockedReason,
          JSON.stringify({ simulatedSeed: true }),
          nowIso
        );
      }
    }

    // Seed initial tamper-evident audit logs
    appendAuditSeed(
      'system',
      'SYSTEM',
      'SEED_INITIALIZED',
      'system',
      'seed-2026',
      { users: users.length, syntheticCases: totalCases },
      nowIso
    );
    appendAuditSeed(
      'exec-1',
      'EXECUTIVE',
      'POLICY_CONFIGURED',
      'system_config',
      'compliance_config',
      DEFAULT_CONFIG.compliance_config,
      nowIso
    );
    appendAuditSeed(
      'l1-west-north',
      'L1_MANAGER',
      'DEFAULT_RULE_REVIEWED',
      'system_config',
      'default_rule',
      DEFAULT_CONFIG.default_rule,
      nowIso
    );
  });

  runSeedTx();
  return { users: users.length, cases: 3000 };
}

// Allow running directly via `tsx src/db/seed.ts`
const isMain = process.argv[1] && process.argv[1].endsWith('seed.ts');
if (isMain) {
  const db = getDb();
  runMigrations(db);
  const reset = process.argv.includes('--reset');
  const res = seedDatabase(db, { reset });
  console.log(`[RecoverIQ Seed] Users: ${res.users}, Synthetic Cases: ${res.cases}`);
  closeDb();
}

import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import { runMigrations } from '../src/db/migrations.js';
import { seedDatabase } from '../src/db/seed.js';
import { computeEntryHash, GENESIS_HASH } from '../src/services/auditService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmpDbPath = path.resolve(__dirname, '../data/loadtest_temp.db');

async function measureEndpoint(
  url: string,
  headers: Record<string, string>,
  totalRequests: number,
  concurrency: number,
  method = 'GET'
) {
  const latencies: number[] = [];
  let okCount = 0;
  let errorCount = 0;
  let cursor = 0;

  const startAll = performance.now();
  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= totalRequests) break;
      const t0 = performance.now();
      try {
        const res = await fetch(url, { method, headers });
        await res.arrayBuffer();
        const dt = performance.now() - t0;
        latencies.push(dt);
        if (res.ok) okCount++;
        else errorCount++;
      } catch {
        errorCount++;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedSec = Math.max(0.001, (performance.now() - startAll) / 1000);
  latencies.sort((a, b) => a - b);
  const pct = (p: number) =>
    latencies.length > 0
      ? Number(latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))].toFixed(2))
      : 0;

  return {
    totalRequests,
    concurrency,
    okCount,
    errorCount,
    throughputRps: Number((totalRequests / elapsedSec).toFixed(1)),
    p50Ms: pct(0.5),
    p95Ms: pct(0.95),
    p99Ms: pct(0.99),
  };
}

async function main() {
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(`${tmpDbPath}${suffix}`)) fs.unlinkSync(`${tmpDbPath}${suffix}`);
  }

  const db = new Database(tmpDbPath);
  db.pragma('journal_mode = WAL');
  runMigrations(db);
  seedDatabase(db, { reset: true });

  // Clone up to 10,500 cases and 20,000 audit entries for realistic scale measurement
  const existingCases = db.prepare('SELECT * FROM cases').all() as Array<Record<string, unknown>>;
  const insCase = db.prepare(`
    INSERT INTO cases (
      id, account_no_hash, account_no_enc, account_last4, borrower_name,
      phone_enc, phone_last4, address_enc, city, state, pincode, lat, lng,
      loan_type, emi_amount, missed_emi_count, outstanding_amount, original_outstanding,
      dpd, dpd_bucket, is_default, status, language, sms_consent, whatsapp_consent,
      email_consent, call_consent, payment_history_json, risk_score, risk_reasons_json,
      priority_score, overdue_amount, statistical_prob, next_best_action_json,
      channel, channel_reason, hardship_flag, broken_ptp_count, no_contact_count,
      latest_sentiment, assigned_agent_id, dispute_reason, dispute_owner_id, dispute_sla_due_at,
      is_synthetic, anonymized_at, closed_at, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?
    )
  `);

  const targetCases = 10500;
  const txCases = db.transaction(() => {
    for (let i = existingCases.length + 1; i <= targetCases; i++) {
      const src = existingCases[i % existingCases.length];
      const id = `scale-${String(i).padStart(5, '0')}`;
      insCase.run(
        id,
        `hash_${id}`,
        src.account_no_enc,
        src.account_last4,
        src.borrower_name,
        src.phone_enc,
        src.phone_last4,
        src.address_enc,
        src.city,
        src.state,
        src.pincode,
        src.lat,
        src.lng,
        src.loan_type,
        src.emi_amount,
        src.missed_emi_count,
        src.outstanding_amount,
        src.original_outstanding,
        src.dpd,
        src.dpd_bucket,
        src.is_default,
        src.status,
        src.language,
        src.sms_consent,
        src.whatsapp_consent,
        src.email_consent,
        src.call_consent,
        src.payment_history_json,
        src.risk_score,
        src.risk_reasons_json,
        src.priority_score,
        src.overdue_amount,
        src.statistical_prob,
        src.next_best_action_json,
        src.channel,
        src.channel_reason,
        src.hardship_flag,
        src.broken_ptp_count,
        src.no_contact_count,
        src.latest_sentiment,
        src.assigned_agent_id,
        src.dispute_reason,
        src.dispute_owner_id,
        src.dispute_sla_due_at,
        src.closed_at,
        src.created_at,
        src.updated_at
      );
    }
  });
  txCases();

  // Grow audit chain to 20,000 entries to benchmark real verification speed
  const lastAudit = db
    .prepare('SELECT seq_no, entry_hash FROM audit_logs ORDER BY seq_no DESC LIMIT 1')
    .get() as { seq_no: number; entry_hash: string };
  let seq = lastAudit.seq_no + 1;
  let prev = lastAudit.entry_hash || GENESIS_HASH;
  const insAudit = db.prepare(`
    INSERT INTO audit_logs (
      id, seq_no, created_at, actor_id, actor_role, action, entity_type, entity_id,
      before_json, after_json, ip_address, user_agent, prev_hash, entry_hash
    ) VALUES (?, ?, ?, 'system', 'SYSTEM', 'SCALE_LOAD_CHECK', 'case', ?, NULL, ?, '127.0.0.1', 'LoadTest', ?, ?)
  `);
  const nowIso = new Date().toISOString();
  const txAudit = db.transaction(() => {
    while (seq <= 20000) {
      const id = uuidv4();
      const entityId = `scale-${String((seq % targetCases) + 1).padStart(5, '0')}`;
      const afterJson = JSON.stringify({ seq });
      const hash = computeEntryHash({
        id,
        seq_no: seq,
        created_at: nowIso,
        actor_id: 'system',
        actor_role: 'SYSTEM',
        action: 'SCALE_LOAD_CHECK',
        entity_type: 'case',
        entity_id: entityId,
        before_json: null,
        after_json: afterJson,
        ip_address: '127.0.0.1',
        user_agent: 'LoadTest',
        prev_hash: prev,
      });
      insAudit.run(id, seq, nowIso, entityId, afterJson, prev, hash);
      prev = hash;
      seq++;
    }
  });
  txAudit();
  db.close();

  // Spawn compiled server process pointing at loadtest_temp.db so config.dbPath reads DB_PATH cleanly
  const { spawn } = await import('child_process');
  const serverProc = spawn('node', [path.resolve(__dirname, '../dist/index.js')], {
    env: { ...process.env, DB_PATH: tmpDbPath, PORT: '4099' },
    stdio: 'pipe',
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Load test server timeout')), 15000);
    serverProc.stdout.on('data', (d) => {
      if (d.toString().includes('listening')) {
        clearTimeout(timer);
        resolve();
      }
    });
    serverProc.stderr.on('data', (d) => console.error('[loadTest server]', d.toString()));
  });
  const base = 'http://127.0.0.1:4099';

  try {
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'exec@recoveriq.in', password: 'RecoverIQ@2026' }),
    });
    const { token } = (await loginRes.json()) as { token: string };
    const authHeaders = { Authorization: `Bearer ${token}` };

    const healthMetrics = await measureEndpoint(`${base}/api/health`, {}, 300, 30);
    const casesMetrics = await measureEndpoint(`${base}/api/cases?page=1&limit=25`, authHeaders, 150, 15);
    const dashboardMetrics = await measureEndpoint(`${base}/api/dashboard/overview`, authHeaders, 60, 8);
    const auditVerifyMetrics = await measureEndpoint(`${base}/api/audit/verify`, authHeaders, 10, 2, 'POST');

    const healthBody = (await (await fetch(`${base}/api/health`)).json()) as { totalCases: number };
    const verifyRes = await fetch(`${base}/api/audit/verify`, { method: 'POST', headers: authHeaders });
    const verifyBody = (await verifyRes.json()) as { totalChecked: number; durationMs: number; valid: boolean };

    const report = {
      measuredAt: new Date().toISOString(),
      dataset: {
        casesCount: healthBody.totalCases,
        auditChainEntries: verifyBody.totalChecked,
        auditChainValid: verifyBody.valid,
        auditVerifySingleRunMs: verifyBody.durationMs,
      },
      hardware: {
        platform: `${os.platform()} ${os.arch()}`,
        cpuModel: os.cpus()[0]?.model || 'Unknown',
        cpuCores: os.cpus().length,
        memoryGb: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
        nodeVersion: process.version,
      },
      endpoints: [
        { name: 'GET /api/health', ...healthMetrics },
        { name: 'GET /api/cases?page=1&limit=25', ...casesMetrics },
        { name: 'GET /api/dashboard/overview', ...dashboardMetrics },
        { name: 'POST /api/audit/verify (20,000 rows)', ...auditVerifyMetrics },
      ],
    };

    const outDir = path.resolve(__dirname, '../src/data');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'loadTestReport.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    serverProc.kill();
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(`${tmpDbPath}${suffix}`)) fs.unlinkSync(`${tmpDbPath}${suffix}`);
    }
  }
}

main();

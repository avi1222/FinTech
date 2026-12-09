import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const tempDbFile = path.join(os.tmpdir(), `recoveriq-recon-${Date.now()}.db`);
process.env.DB_PATH = tempDbFile;
process.env.NODE_ENV = 'test';

let server: Server;
let baseUrl = '';

async function loginAs(email: string) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'RecoverIQ@2026' }),
  });
  return (await res.json()) as { token: string };
}

describe('Phase 3: Payment Reconciliation, Overdue vs Total, Priority Spread & Templates', () => {
  beforeAll(async () => {
    const { closeDb, getDb } = await import('../db/connection.js');
    const { runMigrations } = await import('../db/migrations.js');
    const { seedDatabase } = await import('../db/seed.js');

    const db = getDb(tempDbFile);
    runMigrations(db);
    seedDatabase(db, { reset: true, caseCount: 300 });
    closeDb();

    const { createApp } = await import('../index.js');
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  }, 30000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    const { closeDb } = await import('../db/connection.js');
    closeDb();
    if (fs.existsSync(tempDbFile)) fs.unlinkSync(tempDbFile);
  });

  it('reconciles recovered totals across payment_attempts, public summary, dashboard, scale, and leaderboard', async () => {
    const { getDb } = await import('../db/connection.js');
    const db = getDb();
    const capturedSumRow = db
      .prepare("SELECT COALESCE(SUM(amount), 0) as total FROM payment_attempts WHERE status = 'CAPTURED'")
      .get() as { total: number };
    const expectedTotal = Math.round(capturedSumRow.total);

    const exec = await loginAs('exec@recoveriq.in');

    const pub = (await fetch(`${baseUrl}/api/public/summary`).then((r) => r.json())) as {
      recoveredInr: number;
    };
    expect(pub.recoveredInr).toBe(expectedTotal);

    const dash = (await fetch(`${baseUrl}/api/dashboard/overview`, {
      headers: { Authorization: `Bearer ${exec.token}` },
    }).then((r) => r.json())) as {
      kpi: { recoveredInr: number };
      costPerRecovery: {
        digitalRecoveredInr: number;
        fieldRecoveredInr: number;
        assistedRecoveredInr: number;
      };
    };
    expect(Math.round(dash.kpi.recoveredInr)).toBe(expectedTotal);
    const trackSum = Math.round(
      dash.costPerRecovery.digitalRecoveredInr +
        dash.costPerRecovery.fieldRecoveredInr +
        dash.costPerRecovery.assistedRecoveredInr
    );
    expect(trackSum).toBe(expectedTotal);

    const scale = (await fetch(`${baseUrl}/api/scale/overview`, {
      headers: { Authorization: `Bearer ${exec.token}` },
    }).then((r) => r.json())) as { regions: Array<{ recoveredInr: number }> };
    const scaleSum = Math.round(scale.regions.reduce((s, r) => s + r.recoveredInr, 0));
    expect(scaleSum).toBe(expectedTotal);

    const lb = (await fetch(`${baseUrl}/api/leaderboard`, {
      headers: { Authorization: `Bearer ${exec.token}` },
    }).then((r) => r.json())) as { leaderboard: Array<{ recoveredInr: number; compositeScore: number }> };
    const lbSum = lb.leaderboard.reduce((s, r) => s + r.recoveredInr, 0);
    expect(Math.abs(lbSum - expectedTotal)).toBeLessThanOrEqual(lb.leaderboard.length);

    // Verify rank order matches visible compositeScore descending
    for (let i = 1; i < lb.leaderboard.length; i++) {
      expect(lb.leaderboard[i - 1].compositeScore).toBeGreaterThanOrEqual(
        lb.leaderboard[i].compositeScore
      );
    }
  });

  it('does not credit total outstanding to 0 when only overdue_amount is paid', async () => {
    const { getDb } = await import('../db/connection.js');
    const { paymentGateway } = await import('../adapters/paymentGateway.js');
    const db = getDb();

    const target = db
      .prepare(
        "SELECT id, overdue_amount, outstanding_amount FROM cases WHERE status = 'OVERDUE' AND overdue_amount > 0 AND outstanding_amount > overdue_amount + 5000 LIMIT 1"
      )
      .get() as { id: string; overdue_amount: number; outstanding_amount: number };
    expect(target).toBeDefined();

    const exec = await loginAs('exec@recoveriq.in');
    const initRes = await fetch(`${baseUrl}/api/cases/${target.id}/payments/initiate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${exec.token}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': `recon-partial-${Date.now()}`,
      },
      body: JSON.stringify({ amount: target.overdue_amount, channel: 'DIGITAL_UPI' }),
    });
    expect(initRes.status).toBe(201);
    const { attempt } = (await initRes.json()) as { attempt: { gateway_order_id: string } };

    const envelope = paymentGateway.signWebhookPayload({
      event: 'payment.captured',
      order_id: attempt.gateway_order_id,
      case_id: target.id,
      amount: target.overdue_amount,
    });
    const whRes = await fetch(`${baseUrl}/api/webhooks/payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Gateway-Signature': envelope.signature,
      },
      body: envelope.rawBody,
    });
    expect(whRes.status).toBe(200);

    const updated = db
      .prepare('SELECT status, overdue_amount, outstanding_amount FROM cases WHERE id = ?')
      .get(target.id) as { status: string; overdue_amount: number; outstanding_amount: number };

    expect(updated.overdue_amount).toBe(0);
    expect(updated.outstanding_amount).toBe(target.outstanding_amount - target.overdue_amount);
    expect(updated.status).not.toBe('PAID');
  });

  it('spreads priority_score (<=1% at P100) and renders localized templates without English leakage', async () => {
    const { getDb } = await import('../db/connection.js');
    const { messagingAdapter } = await import('../adapters/messaging.js');
    const db = getDb();

    const pRow = db
      .prepare(
        'SELECT COUNT(*) as total, SUM(CASE WHEN ROUND(priority_score) >= 100 THEN 1 ELSE 0 END) as p100 FROM cases'
      )
      .get() as { total: number; p100: number };
    expect(pRow.p100 / pRow.total).toBeLessThanOrEqual(0.01);

    for (const lang of ['hi', 'mr', 'kn', 'gu', 'ta'] as const) {
      const rendered = messagingAdapter.renderTemplate({
        borrowerName: 'Asha Patil',
        accountLast4: '4321',
        amountInr: 12500,
        language: lang,
        templateCode: 'PAYMENT_LINK',
        paymentLink: 'https://recoveriq.example/p/abc',
      });
      expect(rendered.body).not.toContain('(Overdue now)');
      expect(rendered.body).toContain('RecoverIQ Partner NBFC');
      expect(rendered.body).toContain('1800-000-2026');
      expect(rendered.body).toContain('STOP');
    }
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const tempDbFile = path.join(os.tmpdir(), `recoveriq-api-sec-${Date.now()}.db`);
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
  const data = (await res.json()) as { token: string };
  return data.token;
}

describe('API Authorization Boundaries, PII Masking & Webhook Idempotency', () => {
  beforeAll(async () => {
    const { closeDb, getDb } = await import('../db/connection.js');
    const { runMigrations } = await import('../db/migrations.js');
    const { seedDatabase } = await import('../db/seed.js');

    const db = getDb(tempDbFile);
    runMigrations(db);
    seedDatabase(db, { reset: true, caseCount: 80 });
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

  it('enforces row-level Agent & L2 cross-scope 403 isolation and masks PII in list responses', async () => {
    const puneAgentToken = await loginAs('agent.pune1@recoveriq.in');
    const blrAgentToken = await loginAs('agent.blr1@recoveriq.in');
    const puneL2Token = await loginAs('l2.pune@recoveriq.in');
    const blrL2Token = await loginAs('l2.bengaluru@recoveriq.in');

    const blrListRes = await fetch(`${baseUrl}/api/cases?limit=2`, {
      headers: { Authorization: `Bearer ${blrAgentToken}` },
    });
    const blrList = (await blrListRes.json()) as {
      cases: Array<{ id: string; accountNoMasked: string; phoneMasked: string }>;
    };
    const blrCase = blrList.cases[0];
    expect(blrCase).toBeDefined();
    expect(blrCase.accountNoMasked).toMatch(/^XXXX-XXXX-\d{4}$/);
    expect(blrCase.phoneMasked).toMatch(/^XXXXXX\d{4}$/);

    // Pune Agent cannot view Bengaluru Agent's case -> 403
    const crossAgentRes = await fetch(`${baseUrl}/api/cases/${blrCase.id}`, {
      headers: { Authorization: `Bearer ${puneAgentToken}` },
    });
    expect(crossAgentRes.status).toBe(403);

    // Pune L2 cannot view Bengaluru L2's case -> 403, whereas Bengaluru L2 can -> 200
    const crossL2Res = await fetch(`${baseUrl}/api/cases/${blrCase.id}`, {
      headers: { Authorization: `Bearer ${puneL2Token}` },
    });
    expect(crossL2Res.status).toBe(403);

    const ownL2Res = await fetch(`${baseUrl}/api/cases/${blrCase.id}`, {
      headers: { Authorization: `Bearer ${blrL2Token}` },
    });
    expect(ownL2Res.status).toBe(200);
  });

  it('enforces HMAC verification and duplicate idempotency on payment webhooks', async () => {
    const execToken = await loginAs('exec@recoveriq.in');
    const casesRes = await fetch(`${baseUrl}/api/cases?limit=10`, {
      headers: { Authorization: `Bearer ${execToken}` },
    });
    const casesJson = (await casesRes.json()) as {
      cases: Array<{ id: string; status: string; overdueAmount: number; outstandingAmount: number }>;
    };
    const targetCase = casesJson.cases.find((c) => c.status === 'OVERDUE') || casesJson.cases[0];
    const settleAmount = targetCase.outstandingAmount || targetCase.overdueAmount || 5000;

    // Initiate gateway checkout order
    const initRes = await fetch(`${baseUrl}/api/cases/${targetCase.id}/payments/initiate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${execToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': `init-${targetCase.id}`,
      },
      body: JSON.stringify({ amount: settleAmount, channel: 'DIGITAL_UPI' }),
    });
    expect(initRes.status).toBe(201);
    const initData = (await initRes.json()) as { attempt: { gateway_order_id: string } };
    const orderId = initData.attempt.gateway_order_id;

    // Case must now be PAYMENT_PENDING (never PAID directly)
    const pendingRes = await fetch(`${baseUrl}/api/cases/${targetCase.id}`, {
      headers: { Authorization: `Bearer ${execToken}` },
    });
    const pendingData = (await pendingRes.json()) as { case: { status: string } };
    expect(pendingData.case.status).toBe('PAYMENT_PENDING');

    const { paymentGateway } = await import('../adapters/paymentGateway.js');
    const signed = paymentGateway.signWebhookPayload({
      event: 'payment.captured',
      order_id: orderId,
      payment_id: 'pay_test_001',
      case_id: targetCase.id,
      amount: settleAmount,
    });

    // Reject forged signature
    const badSig = await fetch(`${baseUrl}/api/webhooks/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-gateway-signature': 'invalid-hmac' },
      body: signed.rawBody,
    });
    expect(badSig.status).toBe(401);

    // Accept valid HMAC signature -> PAID
    const okSig = await fetch(`${baseUrl}/api/webhooks/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-gateway-signature': signed.signature },
      body: signed.rawBody,
    });
    expect(okSig.status).toBe(200);
    const okJson = (await okSig.json()) as { status: string; receiptNo: string };
    expect(okJson.status).toBe('PAID');
    expect(okJson.receiptNo).toMatch(/^RCPT-/);

    // Replay same webhook -> duplicate_ignored idempotently
    const replaySig = await fetch(`${baseUrl}/api/webhooks/payment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-gateway-signature': signed.signature },
      body: signed.rawBody,
    });
    expect(replaySig.status).toBe(200);
    const replayJson = (await replaySig.json()) as { duplicate?: boolean };
    expect(replayJson.duplicate).toBe(true);
  });
});

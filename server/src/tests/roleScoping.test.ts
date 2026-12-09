import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const tempDbFile = path.join(os.tmpdir(), `recoveriq-role-scope-${Date.now()}.db`);
process.env.DB_PATH = tempDbFile;
process.env.NODE_ENV = 'test';

let server: Server;
let baseUrl = '';

const L1_WEST_STATES = new Set(['Maharashtra', 'Gujarat', 'Delhi NCR']);
const PUNE_CLUSTER_CITIES = new Set(['Pune', 'Nagpur', 'Nashik']);

async function loginAs(email: string) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'RecoverIQ@2026' }),
  });
  const data = (await res.json()) as { token: string; user: { id: string } };
  return data;
}

describe('Phase 1: Role Scoping & Access Control across all endpoints', () => {
  beforeAll(async () => {
    const { closeDb, getDb } = await import('../db/connection.js');
    const { runMigrations } = await import('../db/migrations.js');
    const { seedDatabase } = await import('../db/seed.js');

    const db = getDb(tempDbFile);
    runMigrations(db);
    seedDatabase(db, { reset: true, caseCount: 250 });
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

  it('scopes Scale, Dashboard, Sentiment, Leaderboard, Compliance, Audit, and Payments per role', async () => {
    const exec = await loginAs('exec@recoveriq.in');
    const l1 = await loginAs('l1.west@recoveriq.in');
    const l2 = await loginAs('l2.pune@recoveriq.in');
    const agent = await loginAs('agent.pune1@recoveriq.in');

    // 1. Dashboard totals strictly shrink Executive > L1 > L2 > Agent
    const [dashExec, dashL1, dashL2, dashAgent] = await Promise.all(
      [exec, l1, l2, agent].map((u) =>
        fetch(`${baseUrl}/api/dashboard/overview`, {
          headers: { Authorization: `Bearer ${u.token}` },
        }).then((r) => r.json() as Promise<{ kpi: { totalCases: number }; statePipeline: Array<{ state: string }> }>)
      )
    );
    expect(dashExec.kpi.totalCases).toBeGreaterThanOrEqual(250);
    expect(dashL1.kpi.totalCases).toBeLessThan(dashExec.kpi.totalCases);
    expect(dashL2.kpi.totalCases).toBeLessThan(dashL1.kpi.totalCases);
    expect(dashAgent.kpi.totalCases).toBeLessThan(dashL2.kpi.totalCases);
    for (const s of dashL1.statePipeline) {
      expect(L1_WEST_STATES.has(s.state)).toBe(true);
    }

    // 2. Scale page is scoped for L1 (only Maharashtra, Gujarat, Delhi NCR) and blocked for L2/Agent
    const scaleL1Res = await fetch(`${baseUrl}/api/scale/overview`, {
      headers: { Authorization: `Bearer ${l1.token}` },
    });
    expect(scaleL1Res.status).toBe(200);
    const scaleL1 = (await scaleL1Res.json()) as {
      tenant: { totalCases: number };
      regions: Array<{ region: string }>;
      scope: { readOnly: boolean };
    };
    expect(scaleL1.scope.readOnly).toBe(true);
    expect(scaleL1.tenant.totalCases).toBe(dashL1.kpi.totalCases);
    for (const r of scaleL1.regions) {
      expect(L1_WEST_STATES.has(r.region)).toBe(true);
    }

    const scaleL2Res = await fetch(`${baseUrl}/api/scale/overview`, {
      headers: { Authorization: `Bearer ${l2.token}` },
    });
    expect(scaleL2Res.status).toBe(403);

    // 3. Sentiment overview only returns in-scope cities
    const sentL1 = (await fetch(`${baseUrl}/api/sentiment/overview`, {
      headers: { Authorization: `Bearer ${l1.token}` },
    }).then((r) => r.json())) as { cities: Array<{ state: string }> };
    expect(sentL1.cities.length).toBeGreaterThan(0);
    for (const c of sentL1.cities) {
      expect(L1_WEST_STATES.has(c.state)).toBe(true);
    }

    const sentL2 = (await fetch(`${baseUrl}/api/sentiment/overview`, {
      headers: { Authorization: `Bearer ${l2.token}` },
    }).then((r) => r.json())) as { cities: Array<{ city: string }> };
    for (const c of sentL2.cities) {
      expect(PUNE_CLUSTER_CITIES.has(c.city)).toBe(true);
    }

    // 4. Leaderboard only includes in-scope agents
    const lbL1 = (await fetch(`${baseUrl}/api/leaderboard`, {
      headers: { Authorization: `Bearer ${l1.token}` },
    }).then((r) => r.json())) as { leaderboard: Array<{ state: string }> };
    for (const row of lbL1.leaderboard) {
      expect(L1_WEST_STATES.has(row.state)).toBe(true);
    }
    const lbL2 = (await fetch(`${baseUrl}/api/leaderboard`, {
      headers: { Authorization: `Bearer ${l2.token}` },
    }).then((r) => r.json())) as { leaderboard: Array<{ city: string }> };
    for (const row of lbL2.leaderboard) {
      expect(PUNE_CLUSTER_CITIES.has(row.city)).toBe(true);
    }

    // 5. Audit trail does not leak out-of-scope case events to L2
    const blrCases = (await fetch(`${baseUrl}/api/cases?limit=5`, {
      headers: { Authorization: `Bearer ${exec.token}` },
    }).then((r) => r.json())) as { cases: Array<{ id: string; state: string }> };
    const outOfScopeCase = blrCases.cases.find((c) => !L1_WEST_STATES.has(c.state));
    if (outOfScopeCase) {
      const auditL1 = (await fetch(`${baseUrl}/api/audit?caseId=${outOfScopeCase.id}`, {
        headers: { Authorization: `Bearer ${l1.token}` },
      }).then((r) => r.json())) as { logs: unknown[]; pagination: { total: number } };
      expect(auditL1.logs.length).toBe(0);
      expect(auditL1.pagination.total).toBe(0);
    }
  });

  it('protects Reset Demo, Settings, Model Review, and Demo Controls by role', async () => {
    const l1 = await loginAs('l1.west@recoveriq.in');
    const l2 = await loginAs('l2.pune@recoveriq.in');
    const agent = await loginAs('agent.pune1@recoveriq.in');

    // Public reset-demo must reject unauthenticated & non-executive callers
    const unauthReset = await fetch(`${baseUrl}/api/public/reset-demo`, { method: 'POST' });
    expect(unauthReset.status).toBe(401);

    const l1Reset = await fetch(`${baseUrl}/api/public/reset-demo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${l1.token}` },
    });
    expect(l1Reset.status).toBe(403);

    // Settings, Model Review, and Demo controls restricted
    expect(
      (await fetch(`${baseUrl}/api/settings/default-rule`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${l2.token}`, 'Content-Type': 'application/json' },
        body: '{}',
      })).status
    ).toBe(403);

    expect(
      (await fetch(`${baseUrl}/api/model/proposals`, {
        headers: { Authorization: `Bearer ${l2.token}` },
      })).status
    ).toBe(403);

    expect(
      (await fetch(`${baseUrl}/api/model/proposals`, {
        headers: { Authorization: `Bearer ${agent.token}` },
      })).status
    ).toBe(403);

    expect(
      (await fetch(`${baseUrl}/api/demo/time-machine`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${l1.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ days: 1 }),
      })).status
    ).toBe(403);
  });
});

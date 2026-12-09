import { expect, test, type Page } from '@playwright/test';

function attachGuards(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedMapTiles: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('response', (resp) => {
    const url = resp.url();
    const isMapTile =
      url.includes('arcgisonline.com') ||
      url.includes('cartocdn.com') ||
      url.includes('tile.openstreetmap.org');
    if (isMapTile && resp.status() >= 400) {
      failedMapTiles.push(`${resp.status()} ${url}`);
    }
  });

  return {
    assertClean: async (label: string) => {
      const text = await page.evaluate(() => document.body?.innerText || '');
      expect(text, `${label}: Access blocked appeared`).not.toContain('Access blocked');
      expect(text, `${label}: NaN appeared`).not.toMatch(/\bNaN\b/);
      expect(text, `${label}: undefined appeared`).not.toMatch(/\bundefined\b/);
      expect(failedMapTiles, `${label}: Map tile failure`).toEqual([]);
      expect(pageErrors, `${label}: Uncaught page error`).toEqual([]);
      expect(consoleErrors, `${label}: Console error`).toEqual([]);
    },
  };
}

test('RecoverIQ full multi-role demo journey from fresh reset', async ({ page, request }) => {
  const guard = attachGuards(page);

  // 1. Fresh Reset (Executive-only) & /health check
  const unauthReset = await request.post('/api/public/reset-demo');
  expect(unauthReset.status()).toBe(401);

  const loginPreRes = await request.post('/api/auth/login', {
    data: { email: 'exec@recoveriq.in', password: 'RecoverIQ@2026' },
  });
  expect(loginPreRes.ok()).toBe(true);
  const { token: preExecToken } = await loginPreRes.json();

  const resetRes = await request.post('/api/public/reset-demo', {
    headers: { Authorization: `Bearer ${preExecToken}` },
  });
  expect(resetRes.ok()).toBe(true);
  const resetBody = await resetRes.json();
  expect(resetBody.cases).toBe(3000);

  const healthRes = await request.get('/api/health');
  expect(healthRes.ok()).toBe(true);
  const health = await healthRes.json();
  expect(health.status).toBe('ok');
  expect(health.totalCases).toBe(3000);

  // 2. Public Landing + Judge Tour
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'One case. One trail. Full visibility.' })).toBeVisible();
  await expect(page.getByText('3,000 cases')).toBeVisible();
  await expect(page.getByText('0 (100% blocked)')).toBeVisible();
  await guard.assertClean('Landing');

  await page.getByRole('button', { name: /Launch Judge Mode/i }).click();
  await expect(page.getByText(/Judge Mode Tour \(1\/11\)/i)).toBeVisible();
  await page.getByRole('button', { name: /Next/i }).last().click();
  await expect(page.getByText(/Judge Mode Tour \(2\/11\)/i)).toBeVisible();
  await page.getByRole('button', { name: /Skip tour/i }).first().click();

  // Navigate back to Landing to verify one-click Executive login card as well
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  // 3. Executive Login -> Control Tower -> Simulator -> Scale
  await page.getByText('exec@recoveriq.in').click();
  await page.waitForURL('**/dashboard', { timeout: 15000 });
  await expect(page.getByRole('heading', { name: 'Operations & Portfolio Command Center' })).toBeVisible();
  await expect(page.getByText('Cost per ₹100 Recovered').first()).toBeVisible();
  await page.waitForTimeout(800);
  await guard.assertClean('Control Tower');

  await page.goto('/demo-check', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/ALL 12\/12 CRITICAL CHECKS PASSED/i)).toBeVisible({ timeout: 10000 });
  await guard.assertClean('Demo Check');

  await page.goto('/model-review', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/Out-of-Time Held-Out Backtest/i).first()).toBeVisible();
  await expect(page.getByText(/Model Card & Governance/i).first()).toBeVisible();
  await guard.assertClean('Model Review');

  await page.goto('/simulator', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /Honest Impact Simulator/i })).toBeVisible();
  await expect(page.getByText(/Simulated on synthetic data/i).first()).toBeVisible();
  await guard.assertClean('Simulator');

  await page.goto('/scale', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /Enterprise Scale/i })).toBeVisible();
  await expect(page.getByText('10,500').first()).toBeVisible();
  await guard.assertClean('Scale');

  // 4. Compliance Page + Audit Trail Verify / Tamper / Restore
  await page.goto('/compliance', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/Violations reaching borrowers:\s*0/i).first()).toBeVisible();
  await expect(page.getByText('Policy pass rate').first()).toBeVisible();
  await guard.assertClean('Compliance');

  await page.goto('/audit', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Verify Integrity/i }).click();
  await expect(page.getByText(/Integrity Verified OK/i).first()).toBeVisible();

  await page.getByRole('button', { name: /Demo: Tamper Row/i }).click();
  await expect(page.getByText(/TAMPERING DETECTED/i).first()).toBeVisible();

  await page.getByRole('button', { name: /Restore Chain/i }).click();
  await expect(page.getByText(/Integrity Verified OK/i).first()).toBeVisible();
  await guard.assertClean('Audit');

  // 5. Sentiment Map + Allocation Overload + Case Detail (NBA + Dossier + Trail)
  await page.goto('/sentiment', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /Borrower Repayment Sentiment Map/i })).toBeVisible({ timeout: 10000 });
  await page.waitForTimeout(1200);
  await guard.assertClean('Sentiment Map');

  await page.goto('/allocation', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/Overloaded/i).first()).toBeVisible();
  await guard.assertClean('Allocation');

  const execToken = await page.evaluate(() => localStorage.getItem('recoveriq_token') || '');
  const listRes = await request.get('/api/cases?limit=10', {
    headers: { Authorization: `Bearer ${execToken}` },
  });
  const listJson = await listRes.json();
  const targetCase =
    listJson.cases.find((c: { status: string }) => c.status === 'OVERDUE') || listJson.cases[0];

  await page.goto(`/cases/${targetCase.id}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Next-Best-Action Recommendation').first()).toBeVisible();
  await expect(page.getByText(/Priority \d+/).first()).toBeVisible();

  const dossierRes = await request.get(`/api/cases/${targetCase.id}/dossier.pdf`, {
    headers: { Authorization: `Bearer ${execToken}` },
  });
  expect(dossierRes.status()).toBe(200);
  expect(dossierRes.headers()['content-type']).toContain('application/pdf');
  await guard.assertClean('Case Detail');

  // 6. Payment Pending -> Signed Webhook -> PAID + Short Link Borrower Portal
  const nudgeRes = await request.post('/api/nudges/send', {
    headers: { Authorization: `Bearer ${execToken}`, 'Content-Type': 'application/json' },
    data: { caseId: targetCase.id, channel: 'WHATSAPP', language: 'hi' },
  });
  expect(nudgeRes.status()).toBe(201);
  const nudgeBody = await nudgeRes.json();
  const shortMatch = JSON.stringify(nudgeBody).match(/\/p\/([A-Za-z0-9_-]+)/);
  expect(shortMatch).not.toBeNull();
  const shortCode = shortMatch![1];

  await page.goto('/nudges-payments', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /Digital Nudge Simulator/i })).toBeVisible();
  await guard.assertClean('Nudges & Payments');

  // Open public Borrower Self-Service Portal & pay via HMAC-verified webhook
  await page.goto(`/p/${shortCode}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/Overdue now/i).first()).toBeVisible();
  await page.getByRole('button', { name: /Pay ₹/i }).first().click();
  await expect(page.getByText(/Payment confirmed via signed webhook/i).first()).toBeVisible({
    timeout: 10000,
  });
  await guard.assertClean('Borrower Portal');

  // 7. Agent 390px Worklist + Plan My Day Route
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByText('agent.pune1@recoveriq.in').click();
  await page.waitForURL('**/agent', { timeout: 15000 });
  await expect(page.getByRole('heading', { name: 'Prioritised Worklist' })).toBeVisible();
  await guard.assertClean('Agent Worklist 390px');

  await page.goto('/agent/route', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /Plan My Day/i })).toBeVisible();
  await expect(page.getByText(/Expected Recovery/i).first()).toBeVisible();
  await page.waitForTimeout(1200);
  await guard.assertClean('Agent Route 390px');
});

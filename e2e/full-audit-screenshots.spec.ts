import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOTS_DIR = path.resolve(process.cwd(), 'SCREENSHOTS');

test('Phase 4: Capture & verify all 4 roles (1440px & 390px) and key flows', async ({ page, request }) => {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));

  // Reset via Executive token
  const loginRes = await request.post('/api/auth/login', {
    data: { email: 'exec@recoveriq.in', password: 'RecoverIQ@2026' },
  });
  const { token: execToken } = await loginRes.json();
  await request.post('/api/public/reset-demo', {
    headers: { Authorization: `Bearer ${execToken}` },
  });

  // 1. Landing 1440px & 390px
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'One case. One trail. Full visibility.' })).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'landing_1440.png'), fullPage: false });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'landing_390.png'), fullPage: false });

  // 2. Executive 1440px: Dashboard, Model Review, Demo Check, Audit, Scale
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByText('exec@recoveriq.in').click();
  await page.waitForURL('**/dashboard', { timeout: 15000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'exec_dashboard_1440.png') });

  await page.goto('/model-review', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/Out-of-Time Held-Out Backtest/i).first()).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'exec_model_review_1440.png'), fullPage: true });

  await page.goto('/demo-check', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/ALL 12\/12 CRITICAL CHECKS PASSED/i)).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'exec_demo_check_1440.png') });

  await page.goto('/cases/case-0001', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Rajesh Deshmukh').first()).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'hero_case_detail_1440.png') });

  // 3. L1 Manager 1440px: Verify sidebar footer scope & Scale scoped view
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByText('l1.west@recoveriq.in').click();
  await page.waitForURL('**/dashboard', { timeout: 15000 });
  await expect(page.getByText('L1 Manager, Maharashtra + Gujarat + Delhi NCR')).toBeVisible();
  await page.goto('/scale', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText(/Maharashtra \+ Gujarat \+ Delhi NCR/i).first()).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'l1_scale_1440.png') });

  // 4. L2 Manager 1440px: Allocation & Auto-balance
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByText('l2.pune@recoveriq.in').click();
  await page.waitForURL('**/allocation', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'l2_allocation_1440.png') });

  // 5. Agent PWA 390px: Worklist, Route, Hero Case
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByText('agent.pune1@recoveriq.in').click();
  await page.waitForURL('**/agent', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'agent_worklist_390.png') });

  await page.goto('/agent/route', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'agent_route_390.png') });

  await page.goto('/agent/cases/case-0001', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Rajesh Deshmukh').first()).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, 'agent_hero_case_390.png') });

  // 6. All 11 Judge Mode steps + Borrower Portal 6 languages
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Launch Judge Mode/i }).click();
  for (let step = 1; step <= 11; step++) {
    await expect(page.getByText(new RegExp(`Judge Mode Tour \\(${step}/11\\)`, 'i'))).toBeVisible({
      timeout: 10000,
    });
    if (step < 11) {
      await page.getByRole('button', { name: /Next/i }).last().click();
    }
  }
  await page.getByRole('button', { name: /Finish/i }).click();

  expect(errors).toEqual([]);
});

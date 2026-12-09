import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const tempDbFile = path.join(os.tmpdir(), `recoveriq-backtest-${Date.now()}.db`);
process.env.DB_PATH = tempDbFile;

describe('Phase 2: Model Review Time-Split Backtest & Model Card', () => {
  let db: import('better-sqlite3').Database;

  beforeAll(async () => {
    const { getDb } = await import('../db/connection.js');
    const { runMigrations } = await import('../db/migrations.js');
    const { seedDatabase } = await import('../db/seed.js');
    db = getDb(tempDbFile);
    runMigrations(db);
    seedDatabase(db, { reset: true, caseCount: 300 });
  }, 30000);

  afterAll(async () => {
    const { closeDb } = await import('../db/connection.js');
    closeDb();
    if (fs.existsSync(tempDbFile)) fs.unlinkSync(tempDbFile);
  });

  it('computes out-of-time backtest metrics and scopes Model Card + Fairness Check', async () => {
    const { computeModelCard, generateLearningProposal } = await import(
      '../services/learningService.js'
    );
    const { toAuthUser } = await import('../middleware/auth.js');

    const l1Row = db
      .prepare("SELECT * FROM users WHERE email = 'l1.west@recoveriq.in'")
      .get() as import('../types/index.js').UserRecord;
    const l1User = toAuthUser(l1Row);

    const execProposal = generateLearningProposal(db);
    const l1Proposal = generateLearningProposal(db, l1User);

    expect(execProposal.impactSummary.casesAnalyzed).toBe(3000);
    expect(l1Proposal.impactSummary.casesAnalyzed).toBeLessThan(3000);

    const bt = execProposal.impactSummary.backtest!;
    expect(bt).toBeDefined();
    expect(bt.trainSize + bt.heldOutSize).toBe(3000);
    expect(bt.before.auc).toBeGreaterThanOrEqual(0);
    expect(bt.before.auc).toBeLessThanOrEqual(1);
    expect(bt.before.brierScore).toBeGreaterThanOrEqual(0);
    expect(bt.after.precisionAtTop10Pct).toBeGreaterThanOrEqual(0);
    expect(bt.after.topDecileRecoveryCapturePct).toBeGreaterThan(0);
    expect(['PROPOSE_UPDATE', 'NO_CHANGE_RECOMMENDED']).toContain(bt.recommendation);

    const cardStrict = computeModelCard(db, undefined, 1);
    expect(cardStrict.featuresUsed.length).toBeGreaterThanOrEqual(8);
    expect(cardStrict.fairnessCheck.byState.length).toBe(5);
    expect(cardStrict.fairnessCheck.byLanguage.length).toBe(6);
    expect(['PASS', 'FLAGGED']).toContain(cardStrict.fairnessCheck.status);
  });
});

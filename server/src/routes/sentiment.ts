import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { CITIES } from '../db/seed.js';
import { authenticate, buildCaseScopeSql, type AuthedRequest } from '../middleware/auth.js';

const router = Router();

router.get('/overview', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const scope = buildCaseScopeSql(req.user!, 'c');

  const cityRows = db
    .prepare(
      `SELECT
        c.city,
        c.state,
        COUNT(bn.id) as sampleSize,
        ROUND(AVG(bn.sentiment), 3) as avgSentiment,
        SUM(CASE WHEN bn.sentiment >= 0.15 THEN 1 ELSE 0 END) as positiveCount,
        SUM(CASE WHEN bn.sentiment > -0.15 AND bn.sentiment < 0.15 THEN 1 ELSE 0 END) as neutralCount,
        SUM(CASE WHEN bn.sentiment <= -0.15 THEN 1 ELSE 0 END) as negativeCount,
        SUM(CASE WHEN bn.hardship_flag = 1 THEN 1 ELSE 0 END) as hardshipCount
       FROM borrower_notes bn
       JOIN cases c ON c.id = bn.case_id
       WHERE (${scope.sql})
       GROUP BY c.city, c.state`
    )
    .all(...scope.params) as Array<{
    city: string;
    state: string;
    sampleSize: number;
    avgSentiment: number;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    hardshipCount: number;
  }>;

  const topReasonStmt = db.prepare(
    `SELECT bn.reason_category as reason, COUNT(*) as cnt
     FROM borrower_notes bn
     JOIN cases c ON c.id = bn.case_id
     WHERE (${scope.sql}) AND c.city = ?
     GROUP BY bn.reason_category
     ORDER BY cnt DESC
     LIMIT 1`
  );

  const cityMap = new Map(cityRows.map((r) => [r.city, r]));
  const cities = CITIES.map((spec) => {
    const stats = cityMap.get(spec.city);
    const top = topReasonStmt.get(...scope.params, spec.city) as
      | { reason: string; cnt: number }
      | undefined;
    const avg = stats?.avgSentiment ?? 0;
    const sampleSize = stats?.sampleSize ?? 0;
    const mood = avg >= 0.15 ? 'POSITIVE' : avg <= -0.15 ? 'NEGATIVE' : 'NEUTRAL';
    return {
      city: spec.city,
      state: spec.state,
      lat: spec.lat,
      lng: spec.lng,
      sampleSize,
      avgSentiment: Number(avg.toFixed(2)),
      positiveCount: stats?.positiveCount ?? 0,
      neutralCount: stats?.neutralCount ?? 0,
      negativeCount: stats?.negativeCount ?? 0,
      hardshipCount: stats?.hardshipCount ?? 0,
      topReason: top?.reason || 'N/A',
      mood,
    };
  }).filter((c) => c.sampleSize > 0 || req.user!.role === 'EXECUTIVE');

  const stateRows = db
    .prepare(
      `SELECT
        c.state,
        COUNT(bn.id) as sampleSize,
        ROUND(AVG(bn.sentiment), 3) as avgSentiment,
        SUM(CASE WHEN bn.sentiment >= 0.15 THEN 1 ELSE 0 END) as positiveCount,
        SUM(CASE WHEN bn.sentiment > -0.15 AND bn.sentiment < 0.15 THEN 1 ELSE 0 END) as neutralCount,
        SUM(CASE WHEN bn.sentiment <= -0.15 THEN 1 ELSE 0 END) as negativeCount,
        SUM(CASE WHEN bn.hardship_flag = 1 THEN 1 ELSE 0 END) as hardshipCount
       FROM borrower_notes bn
       JOIN cases c ON c.id = bn.case_id
       WHERE (${scope.sql})
       GROUP BY c.state
       ORDER BY avgSentiment ASC`
    )
    .all(...scope.params) as Array<{
    state: string;
    sampleSize: number;
    avgSentiment: number;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    hardshipCount: number;
  }>;

  const states = stateRows.map((s) => {
    const posPct = s.sampleSize > 0 ? Math.round((s.positiveCount / s.sampleSize) * 100) : 0;
    const negPct = s.sampleSize > 0 ? Math.round((s.negativeCount / s.sampleSize) * 100) : 0;
    const neuPct = Math.max(0, 100 - posPct - negPct);
    const trend =
      s.avgSentiment <= -0.3
        ? 'Worsening (Hardship cluster)'
        : s.avgSentiment >= 0.1
          ? 'Improving (Cooperative)'
          : 'Mixed / Watch';
    return {
      ...s,
      avgSentiment: Number((s.avgSentiment || 0).toFixed(2)),
      positivePct: posPct,
      neutralPct: neuPct,
      negativePct: negPct,
      trend,
    };
  });

  res.json({ cities, states });
});

router.get('/drilldown', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const scope = buildCaseScopeSql(req.user!, 'c');
  const conditions = [`(${scope.sql})`];
  const params: unknown[] = [...scope.params];

  if (req.query.state) {
    conditions.push('c.state = ?');
    params.push(String(req.query.state));
  }
  if (req.query.city) {
    conditions.push('c.city = ?');
    params.push(String(req.query.city));
  }

  const rows = db
    .prepare(
      `SELECT
        c.id as caseId, c.borrower_name as borrowerName, c.city, c.state, c.pincode,
        c.status, c.risk_score as riskScore, c.channel, c.hardship_flag as hardshipFlag,
        bn.verbatim_text as verbatimText, bn.language, bn.reason_category as reasonCategory,
        bn.sentiment, bn.created_at as notedAt
       FROM borrower_notes bn
       JOIN cases c ON c.id = bn.case_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY bn.created_at DESC
       LIMIT 50`
    )
    .all(...params);

  res.json({ items: rows });
});

export default router;

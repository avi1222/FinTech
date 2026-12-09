import { Router } from 'express';
import { getDb } from '../db/connection.js';
import { CITIES } from '../db/seed.js';
import { authenticate, buildCaseScopeSql, type AuthedRequest } from '../middleware/auth.js';
import { getSimulatedNow } from '../services/clockService.js';

const router = Router();

function computeAggregateLabel(
  avgSentiment: number,
  posPct: number,
  negPct: number
): 'Positive' | 'Neutral' | 'Negative' | 'Mixed' {
  // "Mixed" only if both positive and negative have meaningful share and are near-even
  if (posPct >= 25 && negPct >= 25 && Math.abs(posPct - negPct) <= 10) {
    return 'Mixed';
  }
  if (avgSentiment > 0.2) return 'Positive';
  if (avgSentiment < -0.2) return 'Negative';
  return 'Neutral';
}

router.get('/overview', authenticate, (req: AuthedRequest, res) => {
  const db = getDb();
  const scope = buildCaseScopeSql(req.user!, 'c');
  const simNow = getSimulatedNow(db);
  const thirtyDaysAgoIso = new Date(simNow.getTime() - 30 * 86400_000).toISOString();
  const sixtyDaysAgoIso = new Date(simNow.getTime() - 60 * 86400_000).toISOString();

  const cityRows = db
    .prepare(
      `SELECT
        c.city,
        c.state,
        COUNT(bn.id) as sampleSize,
        ROUND(AVG(bn.sentiment), 3) as avgSentiment,
        SUM(CASE WHEN bn.sentiment > 0.2 THEN 1 ELSE 0 END) as positiveCount,
        SUM(CASE WHEN bn.sentiment >= -0.2 AND bn.sentiment <= 0.2 THEN 1 ELSE 0 END) as neutralCount,
        SUM(CASE WHEN bn.sentiment < -0.2 THEN 1 ELSE 0 END) as negativeCount,
        SUM(CASE WHEN bn.hardship_flag = 1 THEN 1 ELSE 0 END) as hardshipCount,
        AVG(CASE WHEN bn.created_at >= ? THEN bn.sentiment ELSE NULL END) as recent30Avg,
        AVG(CASE WHEN bn.created_at >= ? AND bn.created_at < ? THEN bn.sentiment ELSE NULL END) as prev30Avg
       FROM borrower_notes bn
       JOIN cases c ON c.id = bn.case_id
       WHERE (${scope.sql})
       GROUP BY c.city, c.state`
    )
    .all(thirtyDaysAgoIso, sixtyDaysAgoIso, thirtyDaysAgoIso, ...scope.params) as Array<{
    city: string;
    state: string;
    sampleSize: number;
    avgSentiment: number;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    hardshipCount: number;
    recent30Avg: number | null;
    prev30Avg: number | null;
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
  const user = req.user!;
  const scopedCitiesSpec = CITIES.filter((spec) => {
    if (user.role === 'EXECUTIVE') return true;
    if (user.role === 'L1_MANAGER') {
      const states = user.regionStates.length > 0 ? user.regionStates : user.state ? [user.state] : [];
      return states.includes(spec.state);
    }
    return cityMap.has(spec.city);
  });

  const cities = scopedCitiesSpec.map((spec) => {
    const stats = cityMap.get(spec.city);
    const top = topReasonStmt.get(...scope.params, spec.city) as
      | { reason: string; cnt: number }
      | undefined;
    const avg = stats?.avgSentiment ?? 0;
    const sampleSize = stats?.sampleSize ?? 0;
    const posCount = stats?.positiveCount ?? 0;
    const neuCount = stats?.neutralCount ?? 0;
    const negCount = stats?.negativeCount ?? 0;
    const posPct = sampleSize > 0 ? Math.round((posCount / sampleSize) * 100) : 0;
    const negPct = sampleSize > 0 ? Math.round((negCount / sampleSize) * 100) : 0;
    const neuPct = Math.max(0, 100 - posPct - negPct);
    const label = computeAggregateLabel(avg, posPct, negPct);
    const trendDelta =
      stats?.recent30Avg !== null &&
      stats?.recent30Avg !== undefined &&
      stats?.prev30Avg !== null &&
      stats?.prev30Avg !== undefined
        ? Number((stats.recent30Avg - stats.prev30Avg).toFixed(2))
        : null;

    return {
      city: spec.city,
      state: spec.state,
      lat: spec.lat,
      lng: spec.lng,
      sampleSize,
      smallSampleWarning: sampleSize > 0 && sampleSize < 30,
      insufficientData: sampleSize < 10,
      avgSentiment: Number(avg.toFixed(2)),
      positiveCount: posCount,
      neutralCount: neuCount,
      negativeCount: negCount,
      positivePct: posPct,
      neutralPct: neuPct,
      negativePct: negPct,
      hardshipCount: stats?.hardshipCount ?? 0,
      topReason: top?.reason || 'N/A',
      label,
      mood: label.toUpperCase() as 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE' | 'MIXED',
      trendDelta30d: trendDelta,
    };
  }).filter((c) => c.sampleSize > 0 || req.user!.role === 'EXECUTIVE');

  const stateRows = db
    .prepare(
      `SELECT
        c.state,
        COUNT(bn.id) as sampleSize,
        ROUND(AVG(bn.sentiment), 3) as avgSentiment,
        SUM(CASE WHEN bn.sentiment > 0.2 THEN 1 ELSE 0 END) as positiveCount,
        SUM(CASE WHEN bn.sentiment >= -0.2 AND bn.sentiment <= 0.2 THEN 1 ELSE 0 END) as neutralCount,
        SUM(CASE WHEN bn.sentiment < -0.2 THEN 1 ELSE 0 END) as negativeCount,
        SUM(CASE WHEN bn.hardship_flag = 1 THEN 1 ELSE 0 END) as hardshipCount,
        AVG(CASE WHEN bn.created_at >= ? THEN bn.sentiment ELSE NULL END) as recent30Avg,
        AVG(CASE WHEN bn.created_at >= ? AND bn.created_at < ? THEN bn.sentiment ELSE NULL END) as prev30Avg
       FROM borrower_notes bn
       JOIN cases c ON c.id = bn.case_id
       WHERE (${scope.sql})
       GROUP BY c.state
       ORDER BY avgSentiment ASC`
    )
    .all(thirtyDaysAgoIso, sixtyDaysAgoIso, thirtyDaysAgoIso, ...scope.params) as Array<{
    state: string;
    sampleSize: number;
    avgSentiment: number;
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
    hardshipCount: number;
    recent30Avg: number | null;
    prev30Avg: number | null;
  }>;

  const states = stateRows.map((s) => {
    const posPct = s.sampleSize > 0 ? Math.round((s.positiveCount / s.sampleSize) * 100) : 0;
    const negPct = s.sampleSize > 0 ? Math.round((s.negativeCount / s.sampleSize) * 100) : 0;
    const neuPct = Math.max(0, 100 - posPct - negPct);
    const label = computeAggregateLabel(s.avgSentiment || 0, posPct, negPct);
    const trendDelta =
      s.recent30Avg !== null && s.prev30Avg !== null
        ? Number((s.recent30Avg - s.prev30Avg).toFixed(2))
        : null;
    const trend =
      trendDelta === null
        ? 'Baseline 30d window'
        : trendDelta >= 0.05
          ? `Improving (+${trendDelta} vs prior 30d)`
          : trendDelta <= -0.05
            ? `Worsening (${trendDelta} vs prior 30d)`
            : `Stable (${trendDelta >= 0 ? '+' : ''}${trendDelta} vs prior 30d)`;

    return {
      ...s,
      avgSentiment: Number((s.avgSentiment || 0).toFixed(2)),
      positivePct: posPct,
      neutralPct: neuPct,
      negativePct: negPct,
      label,
      smallSampleWarning: s.sampleSize < 10,
      trendDelta30d: trendDelta,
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

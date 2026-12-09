import type { CaseRow } from '../types/index.js';
import { haversineMeters } from '../routes/cases.js';
import { computeOverdueAmount } from './scoringService.js';

export interface RouteStop {
  stopNumber: number;
  caseId: string;
  borrowerName: string;
  city: string;
  pincode: string;
  lat: number;
  lng: number;
  priorityScore: number;
  riskScore: number;
  overdueAmount: number;
  dpd: number;
  distanceFromPrevKm: number;
  travelMins: number;
  etaIst: string;
  expectedRecoveryInr: number;
}

export interface DayRoutePlan {
  stops: RouteStop[];
  totalStops: number;
  totalDistanceKm: number;
  totalTravelMins: number;
  totalExpectedRecoveryInr: number;
  windowLabel: string;
  generatedAt: string;
}

function formatIstMinutes(totalMinutesFromMidnight: number): string {
  const clamped = Math.min(23 * 60 + 59, Math.max(0, Math.round(totalMinutesFromMidnight)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm} IST`;
}

/**
 * Priority-weighted nearest-neighbour route planner within RBI permitted hours (08:00–19:00 IST).
 * Excludes PAID, DISPUTED, PAYMENT_PENDING, and Hardship/Assisted Care cases.
 */
export function buildAgentDayRoute(
  cases: CaseRow[],
  options?: {
    startHourIst?: number;
    endHourIst?: number;
    maxStops?: number;
    startLat?: number;
    startLng?: number;
  }
): DayRoutePlan {
  const startHour = options?.startHourIst ?? 9.5; // 09:30 IST start
  const endHour = options?.endHourIst ?? 18.5; // finishes before 19:00 IST quiet hours
  const maxStops = options?.maxStops ?? 10;

  const eligible = cases.filter(
    (c) =>
      (c.status === 'OVERDUE' || c.status === 'ESCALATED' || c.status === 'PROMISED') &&
      c.hardship_flag === 0 &&
      c.channel !== 'ASSISTED_RESTRUCTURE'
  );

  if (eligible.length === 0) {
    return {
      stops: [],
      totalStops: 0,
      totalDistanceKm: 0,
      totalTravelMins: 0,
      totalExpectedRecoveryInr: 0,
      windowLabel: `${formatIstMinutes(startHour * 60)} – ${formatIstMinutes(endHour * 60)}`,
      generatedAt: new Date().toISOString(),
    };
  }

  // Start from highest-priority seed if no starting GPS provided
  const pool = [...eligible].sort(
    (a, b) => (b.priority_score || b.risk_score) - (a.priority_score || a.risk_score)
  );
  const candidates = pool.slice(0, Math.max(25, maxStops * 3));

  let curLat = options?.startLat ?? candidates[0].lat;
  let curLng = options?.startLng ?? candidates[0].lng;
  let curMins = startHour * 60;
  const endMins = endHour * 60;

  const remaining = new Set(candidates);
  const stops: RouteStop[] = [];
  let totalDistanceKm = 0;
  let totalTravelMins = 0;
  let totalExpectedRecoveryInr = 0;

  while (remaining.size > 0 && stops.length < maxStops) {
    let best: CaseRow | null = null;
    let bestUtility = -Infinity;
    let bestDistKm = 0;

    for (const c of remaining) {
      const distMeters = haversineMeters(curLat, curLng, c.lat, c.lng);
      const distKm = distMeters / 1000;
      const priority = c.priority_score || c.risk_score || 50;
      // Utility balances priority against travel distance penalty
      const utility = priority / (1 + distKm * 0.45);
      if (utility > bestUtility) {
        bestUtility = utility;
        best = c;
        bestDistKm = distKm;
      }
    }

    if (!best) break;
    remaining.delete(best);

    // Urban travel speed ~22 km/h + 15 min on-site conversation buffer
    const travelMins = stops.length === 0 && options?.startLat === undefined ? 10 : Math.max(6, Math.round((bestDistKm / 22) * 60));
    const arrivalMins = curMins + travelMins;
    if (arrivalMins + 15 > endMins) break;

    const overdue =
      best.overdue_amount > 0
        ? best.overdue_amount
        : computeOverdueAmount(best.emi_amount, best.missed_emi_count, best.outstanding_amount);
    const cureProb = Math.max(0.25, 1 - (best.statistical_prob || 0.4) * 0.65);
    const expectedRec = Math.round(overdue * cureProb);

    stops.push({
      stopNumber: stops.length + 1,
      caseId: best.id,
      borrowerName: best.borrower_name,
      city: best.city,
      pincode: best.pincode,
      lat: best.lat,
      lng: best.lng,
      priorityScore: Math.round(best.priority_score || best.risk_score),
      riskScore: best.risk_score,
      overdueAmount: overdue,
      dpd: best.dpd,
      distanceFromPrevKm: Number(bestDistKm.toFixed(2)),
      travelMins,
      etaIst: formatIstMinutes(arrivalMins),
      expectedRecoveryInr: expectedRec,
    });

    curLat = best.lat;
    curLng = best.lng;
    curMins = arrivalMins + 18; // visit duration
    totalDistanceKm += bestDistKm;
    totalTravelMins += travelMins;
    totalExpectedRecoveryInr += expectedRec;
  }

  return {
    stops,
    totalStops: stops.length,
    totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
    totalTravelMins,
    totalExpectedRecoveryInr,
    windowLabel: `${formatIstMinutes(startHour * 60)} – ${formatIstMinutes(endHour * 60)}`,
    generatedAt: new Date().toISOString(),
  };
}

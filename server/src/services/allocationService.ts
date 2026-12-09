import type Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import { buildCaseScopeSql } from '../middleware/auth.js';
import type { AuthUser } from '../types/index.js';
import { logAudit } from './auditService.js';

export interface AgentAllocationSummary {
  agentId: string;
  name: string;
  email: string;
  city: string;
  state: string;
  pincodes: string[];
  capacity: number;
  activeCases: number;
  paidCases: number;
  recoveryRate: number;
  utilizationPct: number;
}

export interface RebalanceMove {
  caseId: string;
  borrowerName: string;
  pincode: string;
  dpdBucket: string;
  riskScore: number;
  fromAgentId: string | null;
  fromAgentName: string;
  toAgentId: string;
  toAgentName: string;
  reason: string;
}

export interface CityCapacityAlert {
  city: string;
  state: string;
  activeCases: number;
  totalCapacity: number;
  shortfall: number;
  needsMoreAgents: boolean;
}

export interface RebalancePreview {
  before: AgentAllocationSummary[];
  after: AgentAllocationSummary[];
  moves: RebalanceMove[];
  totalMoves: number;
  needsMoreAgentsCities: CityCapacityAlert[];
}

export function getAgentSummaries(db: Database.Database, user: AuthUser): AgentAllocationSummary[] {
  let whereAgent = `u.role = 'AGENT' AND u.active = 1`;
  const params: unknown[] = [];

  if (user.role === 'AGENT') {
    whereAgent += ' AND u.id = ?';
    params.push(user.id);
  } else if (user.role === 'L2_MANAGER') {
    whereAgent += ' AND u.manager_id = ?';
    params.push(user.id);
  } else if (user.role === 'L1_MANAGER') {
    const states = user.regionStates.length > 0 ? user.regionStates : user.state ? [user.state] : [];
    if (states.length === 0) return [];
    whereAgent += ` AND u.state IN (${states.map(() => '?').join(',')})`;
    params.push(...states);
  }

  const rows = db
    .prepare(
      `SELECT
        u.id as agentId, u.name, u.email, u.city, u.state, u.pincodes_json, u.capacity,
        SUM(CASE WHEN c.id IS NOT NULL AND c.status != 'PAID' THEN 1 ELSE 0 END) as activeCases,
        SUM(CASE WHEN c.status = 'PAID' THEN 1 ELSE 0 END) as paidCases,
        COUNT(c.id) as totalCases
       FROM users u
       LEFT JOIN cases c ON c.assigned_agent_id = u.id
       WHERE ${whereAgent}
       GROUP BY u.id
       ORDER BY u.state, u.city, u.name`
    )
    .all(...params) as Array<{
    agentId: string;
    name: string;
    email: string;
    city: string;
    state: string;
    pincodes_json: string;
    capacity: number;
    activeCases: number;
    paidCases: number;
    totalCases: number;
  }>;

  return rows.map((r) => {
    const recoveryRate = r.totalCases > 0 ? Number(((r.paidCases / r.totalCases) * 100).toFixed(1)) : 0;
    const utilizationPct = r.capacity > 0 ? Number(((r.activeCases / r.capacity) * 100).toFixed(1)) : 0;
    return {
      agentId: r.agentId,
      name: r.name,
      email: r.email,
      city: r.city,
      state: r.state,
      pincodes: JSON.parse(r.pincodes_json || '[]'),
      capacity: r.capacity,
      activeCases: r.activeCases,
      paidCases: r.paidCases,
      recoveryRate,
      utilizationPct,
    };
  });
}

export function computeNeedsMoreAgentsCities(agents: AgentAllocationSummary[]): CityCapacityAlert[] {
  const byCity = new Map<string, { state: string; activeCases: number; totalCapacity: number }>();
  for (const a of agents) {
    const cur = byCity.get(a.city) || { state: a.state, activeCases: 0, totalCapacity: 0 };
    cur.activeCases += a.activeCases;
    cur.totalCapacity += a.capacity;
    byCity.set(a.city, cur);
  }
  const alerts: CityCapacityAlert[] = [];
  for (const [city, info] of byCity.entries()) {
    if (info.activeCases > info.totalCapacity) {
      alerts.push({
        city,
        state: info.state,
        activeCases: info.activeCases,
        totalCapacity: info.totalCapacity,
        shortfall: info.activeCases - info.totalCapacity,
        needsMoreAgents: true,
      });
    }
  }
  return alerts;
}

/**
 * Computes a pin-code + DPD bucket + risk + recovery-weighted rebalance plan without mutating DB.
 */
export function computeRebalancePlan(
  db: Database.Database,
  user: AuthUser,
  targetState?: string
): RebalancePreview {
  const before = getAgentSummaries(db, user);
  const agents = targetState
    ? before.filter((a) => a.state === targetState)
    : before;

  if (agents.length < 2) {
    return {
      before,
      after: before,
      moves: [],
      totalMoves: 0,
      needsMoreAgentsCities: computeNeedsMoreAgentsCities(before),
    };
  }

  const scope = buildCaseScopeSql(user, 'c');
  const stateClause = targetState ? ' AND c.state = ?' : '';
  const stateParams = targetState ? [targetState] : [];

  const activeCases = db
    .prepare(
      `SELECT c.id, c.borrower_name, c.city, c.state, c.pincode, c.dpd_bucket, c.risk_score, c.priority_score, c.assigned_agent_id
       FROM cases c
       WHERE (${scope.sql}) AND c.status != 'PAID'${stateClause}
       ORDER BY c.priority_score DESC, c.risk_score DESC, c.dpd DESC`
    )
    .all(...scope.params, ...stateParams) as Array<{
    id: string;
    borrower_name: string;
    city: string;
    state: string;
    pincode: string;
    dpd_bucket: string;
    risk_score: number;
    priority_score: number;
    assigned_agent_id: string | null;
  }>;

  const simLoad = new Map<string, number>();
  const agentById = new Map<string, AgentAllocationSummary>();
  for (const a of agents) {
    simLoad.set(a.agentId, a.activeCases);
    agentById.set(a.agentId, { ...a });
  }

  const avgLoadByCity = new Map<string, number>();
  const agentsByCity = new Map<string, AgentAllocationSummary[]>();
  for (const a of agents) {
    const list = agentsByCity.get(a.city) || [];
    list.push(a);
    agentsByCity.set(a.city, list);
  }
  for (const [city, list] of agentsByCity.entries()) {
    const total = list.reduce((s, a) => s + a.activeCases, 0);
    avgLoadByCity.set(city, total / list.length);
  }

  const moves: RebalanceMove[] = [];

  // Pass 1: Eliminate all >100% capacity overloads within each city/pin cluster
  // Pass 2: Smooth remaining load imbalance / pin mismatches up to reasonable cap
  const sortedForOverload = [...activeCases].sort((a, b) => {
    const loadA = a.assigned_agent_id ? simLoad.get(a.assigned_agent_id) || 0 : 0;
    const capA = a.assigned_agent_id ? agentById.get(a.assigned_agent_id)?.capacity || 100 : 100;
    const loadB = b.assigned_agent_id ? simLoad.get(b.assigned_agent_id) || 0 : 0;
    const capB = b.assigned_agent_id ? agentById.get(b.assigned_agent_id)?.capacity || 100 : 100;
    const overA = loadA > capA ? 1 : 0;
    const overB = loadB > capB ? 1 : 0;
    if (overA !== overB) return overB - overA;
    return b.priority_score - a.priority_score;
  });

  for (const c of sortedForOverload) {
    const cityAgents = agentsByCity.get(c.city);
    if (!cityAgents || cityAgents.length < 2) continue;

    const currentAgent = c.assigned_agent_id ? agentById.get(c.assigned_agent_id) : undefined;
    const avgCityLoad = avgLoadByCity.get(c.city) || 50;
    const currentLoad = c.assigned_agent_id ? simLoad.get(c.assigned_agent_id) || 0 : 999;
    const isOverCapacity = Boolean(currentAgent && currentLoad > currentAgent.capacity);

    if (!isOverCapacity && moves.length >= 120) continue;

    const pinMismatch = currentAgent && !currentAgent.pincodes.includes(c.pincode);
    const overloaded = isOverCapacity || currentLoad > avgCityLoad + 2;
    if (currentAgent && currentAgent.city === c.city && !overloaded && !pinMismatch) {
      continue;
    }

    let bestAgent: AgentAllocationSummary | null = null;
    let bestScore = -Infinity;

    for (const cand of cityAgents) {
      if (cand.agentId === c.assigned_agent_id) continue;
      const candLoad = simLoad.get(cand.agentId) || 0;
      if (candLoad >= cand.capacity) continue;

      const pinScore = cand.pincodes.includes(c.pincode) ? 25 : 0;
      const loadDelta = (isOverCapacity ? cand.capacity : avgCityLoad) - candLoad;
      const perfBonus = c.risk_score >= 65 ? cand.recoveryRate * 0.6 : cand.recoveryRate * 0.2;
      const totalScore = pinScore + loadDelta * 4 + perfBonus;

      if (totalScore > bestScore) {
        bestScore = totalScore;
        bestAgent = cand;
      }
    }

    if (bestAgent) {
      const targetLoad = simLoad.get(bestAgent.agentId) || 0;
      if (currentAgent && !isOverCapacity && targetLoad + 1 >= currentLoad && !pinMismatch) {
        continue;
      }
      if (c.assigned_agent_id && simLoad.has(c.assigned_agent_id)) {
        simLoad.set(c.assigned_agent_id, Math.max(0, (simLoad.get(c.assigned_agent_id) || 1) - 1));
      }
      simLoad.set(bestAgent.agentId, targetLoad + 1);

      moves.push({
        caseId: c.id,
        borrowerName: c.borrower_name,
        pincode: c.pincode,
        dpdBucket: c.dpd_bucket,
        riskScore: c.risk_score,
        fromAgentId: c.assigned_agent_id,
        fromAgentName: currentAgent?.name || 'Unassigned',
        toAgentId: bestAgent.agentId,
        toAgentName: bestAgent.name,
        reason: isOverCapacity
          ? `Relief from overloaded agent (>100% cap) within ${c.city} cluster`
          : pinMismatch
            ? `Pin-code cluster match (${c.pincode}) & workload balance`
            : `Capacity balancing across ${c.city} cluster`,
      });
    }
  }

  const after = before.map((a) => {
    const newActive = simLoad.has(a.agentId) ? simLoad.get(a.agentId)! : a.activeCases;
    return {
      ...a,
      activeCases: newActive,
      utilizationPct: a.capacity > 0 ? Number(((newActive / a.capacity) * 100).toFixed(1)) : 0,
    };
  });

  return {
    before,
    after,
    moves,
    totalMoves: moves.length,
    needsMoreAgentsCities: computeNeedsMoreAgentsCities(after),
  };
}

export function applyRebalancePlan(
  db: Database.Database,
  user: AuthUser,
  moves: RebalanceMove[],
  ipAddress?: string,
  userAgent?: string
): number {
  const nowIso = new Date().toISOString();
  const upd = db.prepare('UPDATE cases SET assigned_agent_id = ?, updated_at = ? WHERE id = ?');
  const insEvt = db.prepare(
    `INSERT INTO case_events (id, case_id, event_type, actor_id, summary, metadata_json, created_at)
     VALUES (?, ?, 'CASE_REALLOCATED', ?, ?, ?, ?)`
  );

  const tx = db.transaction(() => {
    for (const m of moves) {
      upd.run(m.toAgentId, nowIso, m.caseId);
      insEvt.run(
        uuidv4(),
        m.caseId,
        user.id,
        `Reallocated from ${m.fromAgentName} to ${m.toAgentName}: ${m.reason}`,
        JSON.stringify(m),
        nowIso
      );
    }
  });
  tx();

  logAudit(db, {
    actorId: user.id,
    actorRole: user.role,
    action: 'BULK_REBALANCE_APPLIED',
    entityType: 'allocation',
    entityId: `rebalance-${Date.now()}`,
    after: { totalMoves: moves.length, sampleMoves: moves.slice(0, 5) },
    ipAddress,
    userAgent,
  });

  return moves.length;
}

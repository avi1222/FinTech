import React, { useEffect, useState } from 'react';
import { GitBranch, ArrowRightLeft, CheckCircle2, RefreshCw, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { Modal } from '../../components/ui/Modal';
import { SkeletonTable } from '../../components/ui/Skeleton';
import { ErrorBanner } from '../../components/ui/EmptyState';

interface AgentSummary {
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

interface CityCapacityAlert {
  city: string;
  state: string;
  activeCases: number;
  totalCapacity: number;
  shortfall: number;
  needsMoreAgents: boolean;
}

interface RebalanceMove {
  caseId: string;
  borrowerName: string;
  pincode: string;
  dpdBucket: string;
  riskScore: number;
  fromAgentName: string;
  toAgentName: string;
  reason: string;
}

export function AllocationPage() {
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [cityAlerts, setCityAlerts] = useState<CityCapacityAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stateFilter, setStateFilter] = useState('ALL');
  const [message, setMessage] = useState<string | null>(null);

  const [previewData, setPreviewData] = useState<{
    before: AgentSummary[];
    after: AgentSummary[];
    moves: RebalanceMove[];
    totalMoves: number;
    needsMoreAgentsCities: CityCapacityAlert[];
  } | null>(null);
  const [applying, setApplying] = useState(false);

  const [reassignOpen, setReassignOpen] = useState(false);
  const [caseIdInput, setCaseIdInput] = useState('case-0001');
  const [targetAgentId, setTargetAgentId] = useState('');
  const [reason, setReason] = useState('Pin-code cluster optimization');

  const loadAgents = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        agents: AgentSummary[];
        needsMoreAgentsCities: CityCapacityAlert[];
      }>('/api/allocation/agents');
      setAgents(res.agents);
      setCityAlerts(res.needsMoreAgentsCities || []);
      if (res.agents.length > 0 && !targetAgentId) {
        setTargetAgentId(res.agents[0].agentId);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAgents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePreviewRebalance = async () => {
    try {
      const res = await apiFetch<{
        before: AgentSummary[];
        after: AgentSummary[];
        moves: RebalanceMove[];
        totalMoves: number;
        needsMoreAgentsCities: CityCapacityAlert[];
      }>('/api/allocation/rebalance/preview', {
        method: 'POST',
        body: JSON.stringify({ state: stateFilter }),
      });
      setPreviewData(res);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleApplyRebalance = async () => {
    setApplying(true);
    try {
      const res = await apiFetch<{ appliedMoves: number }>('/api/allocation/rebalance/apply', {
        method: 'POST',
        body: JSON.stringify({ state: stateFilter }),
      });
      setPreviewData(null);
      setMessage(`Applied ${res.appliedMoves} pin-code & capacity-weighted reallocations (audit logged).`);
      await loadAgents();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setApplying(false);
    }
  };

  const handleManualReassign = async () => {
    try {
      const res = await apiFetch<{ assignedAgentName: string }>('/api/allocation/reassign', {
        method: 'POST',
        body: JSON.stringify({ caseId: caseIdInput, toAgentId: targetAgentId, reason }),
      });
      setReassignOpen(false);
      setMessage(`Reassigned ${caseIdInput} to ${res.assignedAgentName} (audit logged).`);
      await loadAgents();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const states = Array.from(new Set(agents.map((a) => a.state))).sort();
  const visibleAgents = agents.filter((a) => stateFilter === 'ALL' || a.state === stateFilter);
  const overloadedAgents = visibleAgents.filter((a) => a.utilizationPct > 100);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white">
            Smart Allocation & Capacity Balancing
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Balances workload within same-city pin-code clusters by DPD bucket, priority, and recovery rate.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-xs font-semibold"
          >
            <option value="ALL">All States</option>
            {states.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button
            onClick={() => setReassignOpen(true)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-xs font-semibold flex items-center gap-1.5"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" /> Manual Reassign
          </button>
          <button
            onClick={handlePreviewRebalance}
            className="px-4 py-2 rounded-xl bg-[#0D7A5F] hover:bg-[#149A79] text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <GitBranch className="w-3.5 h-3.5" /> Auto-balance Preview
          </button>
        </div>
      </div>

      {/* Overloaded Agents Banner */}
      {overloadedAgents.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-red-900 dark:text-red-200">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">
                {overloadedAgents.length} agent{overloadedAgents.length > 1 ? 's exceed' : ' exceeds'} 100% capacity:
              </span>{' '}
              {overloadedAgents.map((a) => `${a.name} (${a.utilizationPct}%)`).join(', ')}
            </div>
          </div>
          <button
            onClick={handlePreviewRebalance}
            className="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold shrink-0"
          >
            Auto-balance
          </button>
        </div>
      )}

      {/* Needs More Agents Alert */}
      {cityAlerts.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
          <div>
            <span className="font-bold">Needs more agents:</span>{' '}
            {cityAlerts
              .map((c) => `${c.city} (${c.activeCases} active vs ${c.totalCapacity} capacity, +${c.shortfall} overflow)`)
              .join(' · ')}
          </div>
          <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-950 font-bold shrink-0">
            Needs more agents
          </span>
        </div>
      )}

      {message && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && <ErrorBanner message={error} onRetry={loadAgents} />}

      {loading ? (
        <SkeletonTable rows={8} />
      ) : (
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B131E] border-b border-slate-200 dark:border-[#223247] text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-3 px-4 font-semibold">Agent</th>
                  <th className="py-3 px-4 font-semibold">City / State</th>
                  <th className="py-3 px-4 font-semibold">Pin Cluster</th>
                  <th className="py-3 px-4 font-semibold text-right">Active / Cap</th>
                  <th className="py-3 px-4 font-semibold">Utilization</th>
                  <th className="py-3 px-4 font-semibold text-right">Paid Cases</th>
                  <th className="py-3 px-4 font-semibold text-right">Recovery Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#223247]">
                {visibleAgents.map((a) => {
                  const isOverloaded = a.utilizationPct > 100;
                  return (
                    <tr
                      key={a.agentId}
                      className={
                        isOverloaded
                          ? 'bg-red-50/60 dark:bg-red-950/20'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                      }
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">{a.name}</span>
                          {isOverloaded && (
                            <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200 text-[10px] font-bold">
                              Overloaded
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">{a.email}</div>
                      </td>
                      <td className="py-3 px-4">
                        {a.city}, {a.state}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {a.pincodes.join(', ')}
                      </td>
                      <td className="py-3 px-4 text-right font-semibold tabular-nums">
                        {a.activeCases} / {a.capacity}
                      </td>
                      <td className="py-3 px-4 w-44">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full ${
                                a.utilizationPct > 100
                                  ? 'bg-red-600'
                                  : a.utilizationPct > 85
                                    ? 'bg-amber-500'
                                    : 'bg-[#0D7A5F]'
                              }`}
                              style={{ width: `${Math.min(100, a.utilizationPct)}%` }}
                            />
                          </div>
                          <span className={`tabular-nums w-12 text-right font-semibold ${isOverloaded ? 'text-red-600' : ''}`}>
                            {a.utilizationPct}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">{a.paidCases}</td>
                      <td className="py-3 px-4 text-right font-bold text-[#0D7A5F] dark:text-[#22B08B] tabular-nums">
                        {a.recoveryRate}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bulk Rebalance Preview Modal */}
      <Modal
        open={Boolean(previewData)}
        onClose={() => setPreviewData(null)}
        title="Auto-balance Preview (Before / After Loads)"
        maxWidth="max-w-4xl"
      >
        {previewData && (
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E] border dark:border-[#223247] flex items-center justify-between gap-2">
              <span>
                Proposed moves: <strong>{previewData.totalMoves}</strong> cases within same-city pin clusters
              </span>
              <button
                onClick={handleApplyRebalance}
                disabled={applying || previewData.totalMoves === 0}
                className="px-4 py-2 rounded-xl bg-[#0D7A5F] text-white font-semibold disabled:opacity-50 flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${applying ? 'animate-spin' : ''}`} />
                <span>{applying ? 'Applying...' : 'Confirm & Apply Auto-balance'}</span>
              </button>
            </div>

            {previewData.needsMoreAgentsCities.length > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900">
                <strong>Needs more agents:</strong>{' '}
                {previewData.needsMoreAgentsCities
                  .map((c) => `${c.city} (+${c.shortfall} over city capacity)`)
                  .join(', ')}
              </div>
            )}

            {/* Before vs After Load Comparison */}
            <div className="max-h-44 overflow-y-auto border rounded-xl dark:border-[#223247]">
              <table className="w-full text-left">
                <thead className="bg-slate-50 dark:bg-[#0B131E] sticky top-0">
                  <tr>
                    <th className="p-2">Agent</th>
                    <th className="p-2">City</th>
                    <th className="p-2 text-right">Before Load</th>
                    <th className="p-2 text-right">After Load</th>
                  </tr>
                </thead>
                <tbody className="divide-y dark:divide-[#223247]">
                  {previewData.before
                    .filter((b) => {
                      const a = previewData.after.find((x) => x.agentId === b.agentId);
                      return b.utilizationPct > 100 || (a && a.activeCases !== b.activeCases);
                    })
                    .map((b) => {
                      const a = previewData.after.find((x) => x.agentId === b.agentId)!;
                      return (
                        <tr key={b.agentId}>
                          <td className="p-2 font-semibold">{b.name}</td>
                          <td className="p-2">{b.city}</td>
                          <td className={`p-2 text-right tabular-nums ${b.utilizationPct > 100 ? 'text-red-600 font-bold' : ''}`}>
                            {b.activeCases}/{b.capacity} ({b.utilizationPct}%)
                          </td>
                          <td className="p-2 text-right tabular-nums font-bold text-[#0D7A5F]">
                            {a.activeCases}/{a.capacity} ({a.utilizationPct}%)
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            {previewData.totalMoves === 0 ? (
              <p className="text-slate-500 py-2 text-center">
                Current workload is already balanced across pin-code clusters with no overloaded agents.
              </p>
            ) : (
              <div className="max-h-52 overflow-y-auto border rounded-xl dark:border-[#223247]">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 dark:bg-[#0B131E] sticky top-0">
                    <tr>
                      <th className="p-2.5">Case / Pin</th>
                      <th className="p-2.5">From Agent</th>
                      <th className="p-2.5">To Agent</th>
                      <th className="p-2.5">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y dark:divide-[#223247]">
                    {previewData.moves.slice(0, 60).map((m) => (
                      <tr key={m.caseId}>
                        <td className="p-2.5">
                          <div className="font-semibold">{m.borrowerName}</div>
                          <div className="text-[11px] text-slate-500">
                            {m.caseId} · {m.pincode} · Risk {m.riskScore}
                          </div>
                        </td>
                        <td className="p-2.5 text-slate-600 dark:text-slate-300">{m.fromAgentName}</td>
                        <td className="p-2.5 font-semibold text-[#0D7A5F]">{m.toAgentName}</td>
                        <td className="p-2.5 text-slate-500">{m.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Manual Reassign Modal */}
      <Modal open={reassignOpen} onClose={() => setReassignOpen(false)} title="Manual Case Reassignment">
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">Case ID</label>
            <input
              value={caseIdInput}
              onChange={(e) => setCaseIdInput(e.target.value)}
              placeholder="e.g. case-0001"
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Target Agent</label>
            <select
              value={targetAgentId}
              onChange={(e) => setTargetAgentId(e.target.value)}
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            >
              {agents.map((a) => (
                <option key={a.agentId} value={a.agentId}>
                  {a.name} — {a.city} ({a.activeCases}/{a.capacity})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Audit Reason</label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            />
          </div>
          <button
            onClick={handleManualReassign}
            className="w-full py-2.5 rounded-xl bg-[#0F2942] text-white font-semibold"
          >
            Confirm Reassignment (Audit Logged)
          </button>
        </div>
      </Modal>
    </div>
  );
}

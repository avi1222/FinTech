import React, { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { SkeletonTable } from '../../components/ui/Skeleton';

interface ComplianceOverview {
  totals: {
    totalChecks: number;
    allowedCount: number;
    blockedCount: number;
    complianceRate: number;
  };
  rulesCatalog: Array<{
    code: string;
    title: string;
    description: string;
    active: boolean;
  }>;
  byRule: Array<{ ruleCode: string; count: number }>;
  recentLogs: Array<{
    id: string;
    case_id: string;
    borrower_name: string;
    city: string;
    agent_name: string | null;
    action_type: string;
    decision: 'ALLOWED' | 'BLOCKED';
    rule_code: string;
    reason: string;
    created_at: string;
  }>;
  agentScores: Array<{
    agentId: string;
    name: string;
    city: string;
    totalChecks: number;
    blockedCount: number;
    complianceScore: number;
  }>;
}

export function CompliancePage() {
  const [data, setData] = useState<ComplianceOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<ComplianceOverview>('/api/compliance/overview')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) return <SkeletonTable rows={7} />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[#0F2942] dark:text-white">
          Compliance Engine ("Compliance as Code")
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Every outbound nudge, call log, and field visit passes through a single deterministic RBI fair-practices gate.
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4">
          <div className="text-xs text-slate-500">Total Policy Evaluations</div>
          <div className="text-2xl font-extrabold tabular-nums mt-1">{data.totals.totalChecks}</div>
        </div>
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4">
          <div className="text-xs text-slate-500">Violations Prevented (Blocked)</div>
          <div className="text-2xl font-extrabold text-red-600 tabular-nums mt-1">
            {data.totals.blockedCount}
          </div>
        </div>
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4">
          <div className="text-xs text-slate-500">Portfolio Compliance Rate</div>
          <div className="text-2xl font-extrabold text-[#0D7A5F] tabular-nums mt-1">
            {data.totals.complianceRate}%
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0D7A5F]" /> Active Policy Rules
          </h2>
          <div className="space-y-2.5 text-xs">
            {data.rulesCatalog.map((r) => (
              <div
                key={r.code}
                className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E] border border-slate-200 dark:border-[#223247]"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-[#0F2942] dark:text-emerald-300">
                    {r.code}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                      r.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {r.active ? 'ENFORCED' : 'OFF'}
                  </span>
                </div>
                <div className="text-slate-600 dark:text-slate-300 mt-1">{r.description}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600" /> Recent Policy Decisions
          </h2>
          <div className="max-h-80 overflow-y-auto divide-y dark:divide-[#223247] text-xs">
            {data.recentLogs.map((l) => (
              <div key={l.id} className="py-2.5 flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold">
                    {l.borrower_name} · {l.action_type}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300 mt-0.5">{l.reason}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {l.agent_name || 'System'} · {formatDateTime(l.created_at)}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-semibold shrink-0 inline-flex items-center gap-1 ${
                    l.decision === 'ALLOWED'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-red-100 text-red-800'
                  }`}
                >
                  {l.decision === 'ALLOWED' ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : (
                    <ShieldAlert className="w-3 h-3" />
                  )}
                  {l.rule_code}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Per-Agent Compliance Score */}
      <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-[#223247] text-sm font-bold">
          Per-Agent Compliance Score
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#0B131E]">
              <tr>
                <th className="py-2.5 px-4">Agent</th>
                <th className="py-2.5 px-4">City</th>
                <th className="py-2.5 px-4 text-right">Checks</th>
                <th className="py-2.5 px-4 text-right">Blocked</th>
                <th className="py-2.5 px-4 text-right">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#223247]">
              {data.agentScores.map((a) => (
                <tr key={a.agentId}>
                  <td className="py-2.5 px-4 font-semibold">{a.name}</td>
                  <td className="py-2.5 px-4">{a.city}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{a.totalChecks}</td>
                  <td className="py-2.5 px-4 text-right text-red-600 tabular-nums">{a.blockedCount}</td>
                  <td className="py-2.5 px-4 text-right font-bold text-[#0D7A5F] tabular-nums">
                    {a.complianceScore}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

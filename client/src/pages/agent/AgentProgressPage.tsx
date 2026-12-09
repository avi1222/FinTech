import React, { useEffect, useState } from 'react';
import { Award, TrendingUp, CheckCircle2, Info } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatINR } from '../../lib/format';
import { SkeletonCard } from '../../components/ui/Skeleton';

interface LeaderboardRow {
  agentId: string;
  name: string;
  city: string;
  state: string;
  totalCases: number;
  paidCases: number;
  recoveredInr: number;
  weeklyRecoveredInr: number;
  recoveryRate: number;
  promiseKeptRate: number | null;
  ptpSampleSize: number;
  complianceScore: number;
  compositeScore: number;
  streakDays: number;
  weeklyTargetInr: number;
}

export function AgentProgressPage() {
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [me, setMe] = useState<LeaderboardRow | null>(null);
  const [scopeDescription, setScopeDescription] = useState('');
  const [compositeFormula, setCompositeFormula] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{
      leaderboard: LeaderboardRow[];
      currentAgent: LeaderboardRow | null;
      scopeDescription: string;
      compositeFormula: string;
    }>('/api/leaderboard')
      .then((res) => {
        setRows(res.leaderboard);
        setMe(res.currentAgent);
        setScopeDescription(res.scopeDescription);
        setCompositeFormula(res.compositeFormula);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <SkeletonCard lines={5} />;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-bold text-[#0F2942] dark:text-white">
          Agent Progress & Team Ranking
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Visibility scope: <strong>{scopeDescription || 'Your team + state peers'}</strong> · Ranked ethically (never call volume).
        </p>
      </div>

      {me && (
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Your Verified Metrics (n={me.totalCases})</span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-xs font-bold">
              {me.streakDays}d compliant streak
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
              <div className="text-[11px] text-slate-500">7d Recovered</div>
              <div className="text-sm font-bold tabular-nums">{formatINR(me.weeklyRecoveredInr)}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
              <div className="text-[11px] text-slate-500">PTP Kept</div>
              <div className="text-sm font-bold tabular-nums">
                {me.promiseKeptRate !== null ? `${me.promiseKeptRate}%` : 'Insufficient data'}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
              <div className="text-[11px] text-slate-500">Policy Pass</div>
              <div className="text-sm font-bold tabular-nums">{me.complianceScore}%</div>
            </div>
          </div>
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span>Weekly Target (Last 7 Simulated Days)</span>
              <span className="font-semibold tabular-nums">
                {formatINR(me.weeklyRecoveredInr)} / {formatINR(me.weeklyTargetInr)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#0D7A5F]"
                style={{
                  width: `${Math.min(100, (me.weeklyRecoveredInr / Math.max(1, me.weeklyTargetInr)) * 100)}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#0F2942] dark:text-white flex items-center gap-1.5">
            <Award className="w-4 h-4 text-amber-500" /> Team & Region Performers
          </h2>
          <span
            title={compositeFormula}
            className="text-[11px] text-slate-500 inline-flex items-center gap-1 cursor-help"
          >
            <Info className="w-3.5 h-3.5" /> Composite formula
          </span>
        </div>
        {rows.slice(0, 12).map((r, i) => (
          <div
            key={r.agentId}
            className="flex items-center justify-between py-2 border-b last:border-b-0 border-slate-100 dark:border-[#223247] text-xs"
          >
            <div className="min-w-0">
              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                #{i + 1} {r.name}
              </div>
              <div className="text-[11px] text-slate-500">
                {r.city} · n={r.totalCases} · PTP kept{' '}
                {r.promiseKeptRate !== null ? `${r.promiseKeptRate}%` : 'Insufficient data'}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-bold text-[#0D7A5F] dark:text-[#22B08B] tabular-nums flex items-center gap-1 justify-end">
                <TrendingUp className="w-3.5 h-3.5" /> {r.compositeScore}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums flex items-center gap-1 justify-end">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" /> {r.complianceScore}% pass
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

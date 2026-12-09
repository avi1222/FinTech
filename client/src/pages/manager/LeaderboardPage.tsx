import React, { useEffect, useState } from 'react';
import { Trophy, ShieldCheck, Info } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatINR } from '../../lib/format';
import { SkeletonTable } from '../../components/ui/Skeleton';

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
  complianceSampleSize: number;
  compositeScore: number;
  streakDays: number;
  weeklyTargetInr: number;
  targetAttainmentPct?: number;
  lowSample?: boolean;
}

export function LeaderboardPage() {
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [methodology, setMethodology] = useState('');
  const [compositeFormula, setCompositeFormula] = useState('');
  const [scopeDescription, setScopeDescription] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{
      leaderboard: LeaderboardRow[];
      methodology: string;
      compositeFormula: string;
      scopeDescription: string;
    }>('/api/leaderboard')
      .then((res) => {
        setRows(res.leaderboard);
        setMethodology(res.methodology);
        setCompositeFormula(res.compositeFormula);
        setScopeDescription(res.scopeDescription);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <SkeletonTable rows={8} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-500" /> Ethical Collections Leaderboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Scope: <strong>{scopeDescription}</strong> · {methodology}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold">
          <ShieldCheck className="w-3.5 h-3.5" /> Zero Call-Volume Pressure
        </span>
      </div>

      <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#0B131E] border-b dark:border-[#223247]">
              <tr>
                <th className="py-3 px-4">Rank</th>
                <th className="py-3 px-4">Agent</th>
                <th className="py-3 px-4">City / State</th>
                <th className="py-3 px-4 text-right">7d Weekly / Target</th>
                <th className="py-3 px-4 text-right">Recovery % (n)</th>
                <th className="py-3 px-4 text-right">PTP Kept % (n)</th>
                <th className="py-3 px-4 text-right">Policy Pass %</th>
                <th className="py-3 px-4 text-right">Streak</th>
                <th className="py-3 px-4 text-right">
                  <span
                    className="inline-flex items-center gap-1 cursor-help underline decoration-dotted"
                    title={compositeFormula}
                  >
                    Composite <Info className="w-3.5 h-3.5 text-slate-400" />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#223247]">
              {rows.map((r, idx) => (
                <tr key={r.agentId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-bold tabular-nums">#{idx + 1}</td>
                  <td className="py-3 px-4 font-semibold">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span>{r.name}</span>
                      {r.lowSample && (
                        <span
                          className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold"
                          title="Low sample warning: fewer than 10 assigned cases"
                        >
                          Low sample (n&lt;10)
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    {r.city}, {r.state}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums">
                    <div className="font-semibold text-[#0F2942] dark:text-white">
                      {formatINR(r.weeklyRecoveredInr)}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Target {formatINR(r.weeklyTargetInr)} ({r.targetAttainmentPct ?? Math.round((r.weeklyRecoveredInr / Math.max(1, r.weeklyTargetInr)) * 100)}%)
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums">
                    {r.recoveryRate}% <span className="text-slate-400">(n={r.totalCases})</span>
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums">
                    {r.promiseKeptRate !== null ? (
                      <>
                        {r.promiseKeptRate}% <span className="text-slate-400">(n={r.ptpSampleSize})</span>
                      </>
                    ) : (
                      <span className="text-slate-400">Insufficient data (n={r.ptpSampleSize})</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums">{r.complianceScore}%</td>
                  <td className="py-3 px-4 text-right tabular-nums">{r.streakDays}d</td>
                  <td
                    className="py-3 px-4 text-right font-extrabold text-[#0D7A5F] tabular-nums"
                    title={compositeFormula}
                  >
                    {r.compositeScore}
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

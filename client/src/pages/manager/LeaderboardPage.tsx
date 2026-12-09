import React, { useEffect, useState } from 'react';
import { Trophy, ShieldCheck } from 'lucide-react';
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
  recoveryRate: number;
  promiseKeptRate: number;
  ptpSampleSize: number;
  complianceScore: number;
  complianceSampleSize: number;
  compositeScore: number;
  streakDays: number;
  weeklyTargetInr: number;
}

export function LeaderboardPage() {
  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [methodology, setMethodology] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ leaderboard: LeaderboardRow[]; methodology: string }>('/api/leaderboard')
      .then((res) => {
        setRows(res.leaderboard);
        setMethodology(res.methodology);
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
            Computed strictly from verified database records · {methodology}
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
                <th className="py-3 px-4 text-right">Recovered (INR)</th>
                <th className="py-3 px-4 text-right">Recovery % (n)</th>
                <th className="py-3 px-4 text-right">PTP Kept % (n)</th>
                <th className="py-3 px-4 text-right">Compliance %</th>
                <th className="py-3 px-4 text-right">Streak</th>
                <th className="py-3 px-4 text-right">Composite</th>
              </tr>
            </thead>
            <tbody className="divide-y dark:divide-[#223247]">
              {rows.map((r, idx) => (
                <tr key={r.agentId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-bold tabular-nums">#{idx + 1}</td>
                  <td className="py-3 px-4 font-semibold">{r.name}</td>
                  <td className="py-3 px-4">
                    {r.city}, {r.state}
                  </td>
                  <td className="py-3 px-4 text-right font-semibold tabular-nums">
                    {formatINR(r.recoveredInr)}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums">
                    {r.recoveryRate}% <span className="text-slate-400">(n={r.totalCases})</span>
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums">
                    {r.promiseKeptRate}% <span className="text-slate-400">(n={r.ptpSampleSize})</span>
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums">{r.complianceScore}%</td>
                  <td className="py-3 px-4 text-right tabular-nums">{r.streakDays}d</td>
                  <td className="py-3 px-4 text-right font-extrabold text-[#0D7A5F] tabular-nums">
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

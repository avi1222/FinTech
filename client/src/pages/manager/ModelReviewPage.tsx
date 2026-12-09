import React, { useEffect, useState } from 'react';
import { SlidersHorizontal, CheckCircle2, XCircle, Sparkles } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { SkeletonCard } from '../../components/ui/Skeleton';

interface Proposal {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  explanation: Array<{
    parameter: string;
    before: number;
    after: number;
    evidence: string;
  }>;
  impactSummary: {
    casesAnalyzed: number;
    avgScoreDelta: number;
    channelShiftsToField: number;
    channelShiftsToDigital: number;
    ptpKeptRatePct?: number | null;
    ptpSampleSize?: number;
    nbaOverrideCount?: number;
  };
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export function ModelReviewPage() {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ proposals: Proposal[] }>('/api/model/proposals');
      setProposals(res.proposals);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleGenerate = async () => {
    await apiFetch('/api/model/proposals/generate', { method: 'POST' });
    setMsg('Generated new explainable weight proposal from latest recorded outcomes.');
    load();
  };

  const handleDecision = async (id: string, decision: 'approve' | 'reject') => {
    const res = await apiFetch<{ updatedCases?: number }>(`/api/model/proposals/${id}/${decision}`, {
      method: 'POST',
      body: JSON.stringify({
        reviewNote:
          decision === 'approve'
            ? 'Approved after reviewing before/after channel impact'
            : 'Rejected — holding current weights',
      }),
    });
    setMsg(
      decision === 'approve'
        ? `Approved & applied new weights across ${res.updatedCases} cases (audit logged).`
        : 'Proposal rejected and logged.'
    );
    load();
  };

  if (loading) return <SkeletonCard lines={6} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-[#0D7A5F]" /> Learning Loop & Model Review
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Outcomes (paid, broken PTP, no-contact, hardship) propose explainable weight updates that require Manager/Executive approval.
          </p>
        </div>
        <button
          onClick={handleGenerate}
          className="px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-semibold flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" /> Analyze Outcomes & Propose Update
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {msg}
        </div>
      )}

      <div className="space-y-4">
        {proposals.map((p) => (
          <div
            key={p.id}
            className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold">Proposal {p.id.slice(0, 8)}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-bold ${
                      p.status === 'APPROVED'
                        ? 'bg-emerald-100 text-emerald-800'
                        : p.status === 'REJECTED'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Created {formatDateTime(p.createdAt)} · Analyzed {p.impactSummary.casesAnalyzed.toLocaleString('en-IN')} cases
                </div>
              </div>

              {p.status === 'PENDING' && (
                <div className="flex gap-2 text-xs">
                  <button
                    onClick={() => handleDecision(p.id, 'approve')}
                    className="px-3.5 py-2 rounded-xl bg-[#0D7A5F] text-white font-semibold flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Apply
                  </button>
                  <button
                    onClick={() => handleDecision(p.id, 'reject')}
                    className="px-3.5 py-2 rounded-xl border border-red-300 text-red-700 font-semibold flex items-center gap-1.5"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
                <div className="text-slate-500">Avg Risk Score Delta</div>
                <div className="text-base font-bold tabular-nums">
                  {p.impactSummary.avgScoreDelta >= 0 ? '+' : ''}
                  {p.impactSummary.avgScoreDelta} pts
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
                <div className="text-slate-500">Shifts to Field Track</div>
                <div className="text-base font-bold tabular-nums">
                  {p.impactSummary.channelShiftsToField} cases
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
                <div className="text-slate-500">Shifts to Digital Self-Cure</div>
                <div className="text-base font-bold tabular-nums">
                  {p.impactSummary.channelShiftsToDigital} cases
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
                <div className="text-slate-500">Queried PTP Kept Rate</div>
                <div className="text-base font-bold tabular-nums">
                  {p.impactSummary.ptpKeptRatePct !== null && p.impactSummary.ptpKeptRatePct !== undefined
                    ? `${p.impactSummary.ptpKeptRatePct}%`
                    : 'Insufficient data'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
                <div className="text-slate-500">Manager NBA Overrides</div>
                <div className="text-base font-bold tabular-nums">
                  {p.impactSummary.nbaOverrideCount ?? 0}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border rounded-xl dark:border-[#223247]">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-[#0B131E]">
                  <tr>
                    <th className="py-2 px-3">Weight Parameter</th>
                    <th className="py-2 px-3 text-right">Before</th>
                    <th className="py-2 px-3 text-right">Proposed</th>
                    <th className="py-2 px-3">Empirical Explanation</th>
                  </tr>
                </thead>
                <tbody className="divide-y dark:divide-[#223247]">
                  {p.explanation.map((e) => (
                    <tr key={e.parameter}>
                      <td className="py-2.5 px-3 font-mono font-semibold">{e.parameter}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums">{e.before}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-[#0D7A5F] tabular-nums">
                        {e.after}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{e.evidence}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import {
  SlidersHorizontal,
  CheckCircle2,
  XCircle,
  Sparkles,
  ShieldAlert,
  FileText,
  Scale,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { SkeletonCard } from '../../components/ui/Skeleton';

interface SplitMetrics {
  sampleSize: number;
  positiveRatePct: number;
  auc: number;
  brierScore: number;
  precisionAtTop10Pct: number;
  precisionAtTop100: number;
  topDecileRecoveryCapturePct: number;
}

interface BacktestComparison {
  trainSize: number;
  heldOutSize: number;
  splitCutoffDate: string;
  recommendation: 'PROPOSE_UPDATE' | 'NO_CHANGE_RECOMMENDED';
  recommendationReason: string;
  before: SplitMetrics;
  after: SplitMetrics;
}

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
    backtest?: BacktestComparison;
  };
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

interface FairnessGroupMetric {
  group: string;
  count: number;
  avgRiskScore: number;
  fieldRoutingRatePct: number;
}

interface ModelCardData {
  scopeLabel: string;
  featuresUsed: Array<{ name: string; description: string }>;
  explainabilityMethod: string;
  dataWindow: {
    from: string;
    to: string;
    totalCases: number;
    trainCases: number;
    heldOutCases: number;
  };
  limitations: string[];
  fairnessCheck: {
    thresholdPct: number;
    byState: FairnessGroupMetric[];
    byLanguage: FairnessGroupMetric[];
    maxStateFieldGapPct: number;
    maxLanguageFieldGapPct: number;
    maxStateRiskGap: number;
    maxLanguageRiskGap: number;
    status: 'PASS' | 'FLAGGED';
    summary: string;
  };
}

export function ModelReviewPage() {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [modelCard, setModelCard] = useState<ModelCardData | null>(null);
  const [fairnessThreshold, setFairnessThreshold] = useState(15);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async (threshold = fairnessThreshold) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ proposals: Proposal[]; modelCard: ModelCardData }>(
        `/api/model/proposals?fairnessThreshold=${threshold}`
      );
      setProposals(res.proposals);
      setModelCard(res.modelCard);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(fairnessThreshold);
  }, [fairnessThreshold]);

  const handleGenerate = async () => {
    await apiFetch('/api/model/proposals/generate', { method: 'POST' });
    setMsg('Ran time-split coordinate search backtest and generated explainable model review.');
    load();
  };

  const handleDecision = async (id: string, decision: 'approve' | 'reject') => {
    const res = await apiFetch<{ updatedCases?: number }>(`/api/model/proposals/${id}/${decision}`, {
      method: 'POST',
      body: JSON.stringify({
        reviewNote:
          decision === 'approve'
            ? 'Approved after reviewing held-out backtest & channel impact'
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
            <SlidersHorizontal className="w-5 h-5 text-[#0D7A5F]" /> Learning Loop, Backtest &amp; Model Card
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Time-split coordinate search on 70% training history, evaluated on 30% held-out accounts. Changes require Manager/Executive approval.
          </p>
        </div>
        <button
          onClick={handleGenerate}
          className="px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-semibold flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" /> Run Time-Split Backtest &amp; Fit
        </button>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
          {msg}
        </div>
      )}

      {/* Proposals with Held-Out Backtest */}
      <div className="space-y-4">
        {proposals.map((p) => {
          const bt = p.impactSummary.backtest;
          const noChange = bt?.recommendation === 'NO_CHANGE_RECOMMENDED';
          return (
            <div
              key={p.id}
              className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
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
                    {bt && (
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-bold ${
                          noChange
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {noChange ? 'No change recommended' : 'Held-out improvement verified'}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Created {formatDateTime(p.createdAt)} · Analyzed {p.impactSummary.casesAnalyzed.toLocaleString('en-IN')} scoped cases
                  </div>
                </div>

                {p.status === 'PENDING' && (
                  <div className="flex gap-2 text-xs">
                    <button
                      onClick={() => handleDecision(p.id, 'approve')}
                      disabled={noChange}
                      title={noChange ? 'No held-out metric improvement; keeping current weights' : 'Approve & apply weights'}
                      className="px-3.5 py-2 rounded-xl bg-[#0D7A5F] text-white font-semibold flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Apply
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

              {bt && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B131E] border border-slate-200 dark:border-[#223247] space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-[#0F2942] dark:text-white">
                      Out-of-Time Held-Out Backtest (Train n={bt.trainSize} · Held-Out n={bt.heldOutSize})
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Split cutoff: {bt.splitCutoffDate.slice(0, 10)}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{bt.recommendationReason}</p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="text-slate-500 border-b dark:border-[#223247]">
                          <th className="py-1.5 pr-3">Held-Out Metric (n={bt.heldOutSize})</th>
                          <th className="py-1.5 px-3 text-right">Current Weights</th>
                          <th className="py-1.5 px-3 text-right">Proposed Fit</th>
                          <th className="py-1.5 pl-3 text-right">Delta</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y dark:divide-[#223247] tabular-nums">
                        <tr>
                          <td className="py-1.5 pr-3 font-medium">ROC AUC (higher = better)</td>
                          <td className="py-1.5 px-3 text-right">{bt.before.auc.toFixed(4)}</td>
                          <td className="py-1.5 px-3 text-right font-bold">{bt.after.auc.toFixed(4)}</td>
                          <td className="py-1.5 pl-3 text-right font-mono">
                            {(bt.after.auc - bt.before.auc >= 0 ? '+' : '') + (bt.after.auc - bt.before.auc).toFixed(4)}
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1.5 pr-3 font-medium">Precision @ Top 10% Risk</td>
                          <td className="py-1.5 px-3 text-right">{bt.before.precisionAtTop10Pct}%</td>
                          <td className="py-1.5 px-3 text-right font-bold">{bt.after.precisionAtTop10Pct}%</td>
                          <td className="py-1.5 pl-3 text-right font-mono">
                            {(bt.after.precisionAtTop10Pct - bt.before.precisionAtTop10Pct >= 0 ? '+' : '') +
                              (bt.after.precisionAtTop10Pct - bt.before.precisionAtTop10Pct).toFixed(1)}
                            %
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1.5 pr-3 font-medium">Precision @ Top 100</td>
                          <td className="py-1.5 px-3 text-right">{bt.before.precisionAtTop100}%</td>
                          <td className="py-1.5 px-3 text-right font-bold">{bt.after.precisionAtTop100}%</td>
                          <td className="py-1.5 pl-3 text-right font-mono">
                            {(bt.after.precisionAtTop100 - bt.before.precisionAtTop100 >= 0 ? '+' : '') +
                              (bt.after.precisionAtTop100 - bt.before.precisionAtTop100).toFixed(1)}
                            %
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1.5 pr-3 font-medium">Overdue Captured in Top Decile</td>
                          <td className="py-1.5 px-3 text-right">{bt.before.topDecileRecoveryCapturePct}%</td>
                          <td className="py-1.5 px-3 text-right font-bold">{bt.after.topDecileRecoveryCapturePct}%</td>
                          <td className="py-1.5 pl-3 text-right font-mono">
                            {(bt.after.topDecileRecoveryCapturePct - bt.before.topDecileRecoveryCapturePct >= 0 ? '+' : '') +
                              (bt.after.topDecileRecoveryCapturePct - bt.before.topDecileRecoveryCapturePct).toFixed(1)}
                            %
                          </td>
                        </tr>
                        <tr>
                          <td className="py-1.5 pr-3 font-medium">Brier Score (lower = better)</td>
                          <td className="py-1.5 px-3 text-right">{bt.before.brierScore.toFixed(4)}</td>
                          <td className="py-1.5 px-3 text-right font-bold">{bt.after.brierScore.toFixed(4)}</td>
                          <td className="py-1.5 pl-3 text-right font-mono">
                            {(bt.after.brierScore - bt.before.brierScore >= 0 ? '+' : '') +
                              (bt.after.brierScore - bt.before.brierScore).toFixed(4)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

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
                  <div className="text-slate-500">Shifts to Digital</div>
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
                      <th className="py-2 px-3">Backtest &amp; Cohort Explanation</th>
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

              {p.reviewedAt && (
                <div className="text-[11px] text-slate-500">
                  Reviewed at {formatDateTime(p.reviewedAt)} · Note: {p.reviewNote}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Model Card & Fairness Check */}
      {modelCard && (
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#0D7A5F]" /> Model Card &amp; Governance ({modelCard.scopeLabel})
              </h2>
              <p className="text-xs text-slate-500">
                Data window: {modelCard.dataWindow.from.slice(0, 10)} → {modelCard.dataWindow.to.slice(0, 10)} ·{' '}
                {modelCard.dataWindow.totalCases.toLocaleString('en-IN')} cases ({modelCard.dataWindow.trainCases} train /{' '}
                {modelCard.dataWindow.heldOutCases} held-out)
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 ${
                modelCard.fairnessCheck.status === 'PASS'
                  ? 'bg-emerald-100 text-emerald-900'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {modelCard.fairnessCheck.status === 'PASS' ? (
                <Scale className="w-3.5 h-3.5" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5" />
              )}
              Fairness Check: {modelCard.fairnessCheck.status}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B131E] space-y-2">
              <div className="font-bold text-sm">Features Used &amp; Explainability</div>
              <p className="text-slate-600 dark:text-slate-300">{modelCard.explainabilityMethod}</p>
              <ul className="space-y-1 pt-1">
                {modelCard.featuresUsed.map((f) => (
                  <li key={f.name} className="flex items-start gap-2">
                    <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-white dark:bg-[#111C2B] border dark:border-[#223247] shrink-0">
                      {f.name}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">{f.description}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B131E] space-y-3">
              <div className="font-bold text-sm">Known Limitations &amp; Guardrails</div>
              <ul className="list-disc pl-4 space-y-1.5 text-slate-600 dark:text-slate-300">
                {modelCard.limitations.map((lim) => (
                  <li key={lim}>{lim}</li>
                ))}
              </ul>

              <div className="pt-2 border-t dark:border-[#223247] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">Fairness Parity Threshold (%)</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={fairnessThreshold}
                    onChange={(e) => setFairnessThreshold(Math.max(1, Math.min(50, Number(e.target.value) || 15)))}
                    className="w-20 px-2 py-1 rounded-lg border dark:bg-[#111C2B] dark:border-[#223247] font-mono text-right"
                  />
                </div>
                <p className="text-slate-600 dark:text-slate-300">{modelCard.fairnessCheck.summary}</p>
              </div>
            </div>
          </div>

          {/* Fairness Parity Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="border rounded-xl dark:border-[#223247] overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-[#0B131E] font-bold flex justify-between">
                <span>State Parity (Field Gap: {modelCard.fairnessCheck.maxStateFieldGapPct}%)</span>
                <span className="text-slate-500">Risk Gap: {modelCard.fairnessCheck.maxStateRiskGap} pts</span>
              </div>
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b dark:border-[#223247] text-slate-500">
                    <th className="py-1.5 px-3">State</th>
                    <th className="py-1.5 px-3 text-right">n</th>
                    <th className="py-1.5 px-3 text-right">Avg Risk</th>
                    <th className="py-1.5 px-3 text-right">Field %</th>
                  </tr>
                </thead>
                <tbody className="divide-y dark:divide-[#223247] tabular-nums">
                  {modelCard.fairnessCheck.byState.map((g) => (
                    <tr key={g.group}>
                      <td className="py-1.5 px-3 font-medium">{g.group}</td>
                      <td className="py-1.5 px-3 text-right">{g.count}</td>
                      <td className="py-1.5 px-3 text-right">{g.avgRiskScore}</td>
                      <td className="py-1.5 px-3 text-right">{g.fieldRoutingRatePct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="border rounded-xl dark:border-[#223247] overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-[#0B131E] font-bold flex justify-between">
                <span>Language Parity (Field Gap: {modelCard.fairnessCheck.maxLanguageFieldGapPct}%)</span>
                <span className="text-slate-500">Risk Gap: {modelCard.fairnessCheck.maxLanguageRiskGap} pts</span>
              </div>
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b dark:border-[#223247] text-slate-500">
                    <th className="py-1.5 px-3">Language</th>
                    <th className="py-1.5 px-3 text-right">n</th>
                    <th className="py-1.5 px-3 text-right">Avg Risk</th>
                    <th className="py-1.5 px-3 text-right">Field %</th>
                  </tr>
                </thead>
                <tbody className="divide-y dark:divide-[#223247] tabular-nums">
                  {modelCard.fairnessCheck.byLanguage.map((g) => (
                    <tr key={g.group}>
                      <td className="py-1.5 px-3 font-medium uppercase">{g.group}</td>
                      <td className="py-1.5 px-3 text-right">{g.count}</td>
                      <td className="py-1.5 px-3 text-right">{g.avgRiskScore}</td>
                      <td className="py-1.5 px-3 text-right">{g.fieldRoutingRatePct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

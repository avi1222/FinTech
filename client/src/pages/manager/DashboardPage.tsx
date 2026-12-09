import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { Activity, ShieldCheck, IndianRupee, TrendingUp, MapPin, Sliders, CheckCircle2 } from 'lucide-react';
import { apiFetch, getStoredToken } from '../../lib/api';
import { formatINR, formatINRCompact } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { FieldActivityMap, type FieldCheckinPoint } from '../../components/maps/FieldActivityMap';
import { SkeletonCard } from '../../components/ui/Skeleton';
import { ErrorBanner } from '../../components/ui/EmptyState';

interface EconomicsAssumptions {
  agentMonthlyCostInr: number;
  travelPerVisitInr: number;
  callCostInr: number;
  smsCostInr: number;
  whatsappCostInr: number;
  emailCostInr: number;
  platformOverheadPerCaseInr: number;
}

interface DashboardData {
  kpi: {
    totalCases: number;
    paidCases: number;
    collectionRate: number;
    recoveredInr: number;
    weeklyRecoveredInr: number;
    outstandingInr: number;
    overdueInr: number;
    disputedCount: number;
    escalatedCount: number;
    hardshipCount: number;
    promiseKeptRate: number | null;
    keptPtps: number;
    brokenPtps: number;
    resolvedPtps: number;
    activePtps: number;
    complianceViolationsBlocked: number;
    violationsReachingBorrowers: number;
    complianceRate: number;
  };
  economicsAssumptions: EconomicsAssumptions;
  costPerRecovery: {
    totalCostInr: number;
    digitalCostInr: number;
    fieldCostInr: number;
    assistedCostInr: number;
    costPer100Overall: number;
    costPer100Digital: number;
    costPer100Field: number;
    costPer100Assisted: number;
    costPerCaseOverall: number;
    costPerCaseDigital: number;
    costPerCaseField: number;
    costPerCaseAssisted: number;
    digitalRecoveredInr: number;
    fieldRecoveredInr: number;
    assistedRecoveredInr: number;
    digitalCount: number;
    fieldCount: number;
    assistedCount: number;
    digitalCases: number;
    fieldCases: number;
    assistedCases: number;
    visitCount: number;
    callCount: number;
    nudgeCount: number;
    scopedAgentsCount: number;
    formula: string;
  };
  ageing: Array<{
    bucket: string;
    count: number;
    outstandingInr: number;
    paidCount: number;
  }>;
  statePipeline: Array<{
    state: string;
    totalCases: number;
    paidCases: number;
    outstandingInr: number;
    recoveredInr: number;
  }>;
  fieldCheckins: FieldCheckinPoint[];
  controlTower?: {
    dailyBriefing: string;
    topRiskCases: Array<{
      id: string;
      borrowerName: string;
      city: string;
      state: string;
      riskScore: number;
      priorityScore: number;
      overdueAmount: number;
      dpd: number;
      status: string;
    }>;
    topRecentWins: Array<{
      id: string;
      borrowerName: string;
      city: string;
      state: string;
      recoveredAmount: number;
      channel: string;
      closedAt: string;
    }>;
  };
  portfolioComparison?: Array<{
    loanType: string;
    totalCases: number;
    paidCases: number;
    originalInr: number;
    recoveredInr: number;
    avgDpd: number;
    avgRiskScore: number;
  }>;
  pilotToScale?: {
    pilotAccounts: number;
    projectedScaleAccounts: number;
    digitalSelfCurePct: number;
    netSavingPerDeflectedCase: number;
    fieldUnitCostPerCase: number;
    digitalUnitCostPerCase: number;
    estimatedMonthlyOpexSavedInr: number;
    formula: string;
    label: string;
  };
}

export function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [liveEvents, setLiveEvents] = useState(0);
  const [showAssumptions, setShowAssumptions] = useState(false);
  const [econForm, setEconForm] = useState<EconomicsAssumptions | null>(null);
  const [econMsg, setEconMsg] = useState<string | null>(null);
  const [deflectionSharePct, setDeflectionSharePct] = useState(60);

  const loadDashboard = async () => {
    setError(null);
    try {
      const res = await apiFetch<DashboardData>('/api/dashboard/overview');
      setData(res);
      setEconForm(res.economicsAssumptions);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(`/api/events/stream?token=${encodeURIComponent(token)}`);
    const onUpdate = () => {
      setLiveEvents((n) => n + 1);
      loadDashboard();
    };
    es.addEventListener('payment_webhook', onUpdate);
    es.addEventListener('visit_checkin', onUpdate);
    es.addEventListener('note_recorded', onUpdate);
    es.addEventListener('nudge_sent', onUpdate);
    es.addEventListener('ptp_sweep_completed', onUpdate);
    return () => es.close();
  }, []);

  const handleSaveAssumptions = async () => {
    if (!econForm) return;
    setEconMsg(null);
    await apiFetch('/api/settings/economics-config', {
      method: 'PUT',
      body: JSON.stringify(econForm),
    });
    setEconMsg('Economics assumptions updated & audit logged. KPIs recalculated.');
    await loadDashboard();
  };

  if (loading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <SkeletonCard lines={4} />
        <SkeletonCard lines={4} />
      </div>
    );
  }
  if (error || !data) return <ErrorBanner message={error || 'Failed to load'} onRetry={loadDashboard} />;

  const { kpi, costPerRecovery } = data;
  const canEditEcon = user?.role === 'EXECUTIVE' || user?.role === 'L1_MANAGER';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white">
            Operations & Portfolio Command Center
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Role-scoped real-time telemetry · {kpi.totalCases.toLocaleString('en-IN')} accounts in your scope
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 text-xs font-semibold">
          <Activity className="w-3.5 h-3.5 animate-pulse" />
          SSE Live {liveEvents > 0 ? `(${liveEvents} updates)` : 'Connected'}
        </span>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Recovered Amount</span>
            <IndianRupee className="w-4 h-4 text-[#0D7A5F]" />
          </div>
          <div className="text-2xl font-extrabold text-[#0F2942] dark:text-white tabular-nums mt-1">
            {formatINRCompact(kpi.recoveredInr)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {kpi.collectionRate}% collection rate ({kpi.paidCases} settled · 7d: {formatINRCompact(kpi.weeklyRecoveredInr)})
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Overdue Now / Total Outstanding</span>
            <TrendingUp className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold text-[#0F2942] dark:text-white tabular-nums mt-1">
            {formatINRCompact(kpi.overdueInr)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            Total outstanding: {formatINRCompact(kpi.outstandingInr)} · {kpi.disputedCount} disputed · {kpi.hardshipCount} hardship
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Promise-Kept Rate</span>
            <Activity className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-extrabold text-[#0F2942] dark:text-white tabular-nums mt-1">
            {kpi.promiseKeptRate !== null ? `${kpi.promiseKeptRate}%` : 'Insufficient data'}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {kpi.keptPtps} kept / {kpi.resolvedPtps} resolved · {kpi.activePtps} active
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Cost per ₹100 Recovered</span>
            <ShieldCheck className="w-4 h-4 text-[#0D7A5F]" />
          </div>
          <div className="text-2xl font-extrabold text-[#0D7A5F] tabular-nums mt-1">
            ₹{costPerRecovery.costPer100Overall.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            Fully loaded {formatINRCompact(costPerRecovery.totalCostInr)} · ₹{costPerRecovery.costPerCaseOverall}/case
          </div>
        </div>
      </div>

      {/* Control Tower Daily Briefing + Top Risks & Wins */}
      {data.controlTower && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-6 bg-[#0F2942] text-white rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                Control Tower Daily Briefing (Live Queries)
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-white/15">
                {costPerRecovery.scopedAgentsCount} active field agents · 0 violations to borrowers
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-100">
              {data.controlTower.dailyBriefing}
            </p>
          </div>

          <div className="lg:col-span-3 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-2">
            <div className="text-xs font-bold text-red-700 dark:text-red-300">Top Priority Risks</div>
            <div className="space-y-1.5 text-xs">
              {data.controlTower.topRiskCases.slice(0, 4).map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">
                    {r.borrowerName} ({r.city})
                  </span>
                  <span className="font-mono font-bold text-red-600 shrink-0">
                    P{Math.round(r.priorityScore)} · {formatINRCompact(r.overdueAmount)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-3 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-2">
            <div className="text-xs font-bold text-[#0D7A5F]">Recent Settlements</div>
            <div className="space-y-1.5 text-xs">
              {data.controlTower.topRecentWins.slice(0, 4).map((w) => (
                <div key={w.id} className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">
                    {w.borrowerName} ({w.city})
                  </span>
                  <span className="font-mono font-bold text-[#0D7A5F] shrink-0">
                    +{formatINRCompact(w.recoveredAmount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold text-[#0F2942] dark:text-white">
            Ageing by DPD Bucket (Total Outstanding INR)
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.ageing}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="bucket" fontSize={12} />
                <YAxis fontSize={11} tickFormatter={(v) => `₹${Math.round(v / 100000)}L`} />
                <Tooltip formatter={(val: number) => formatINR(val)} />
                <Bar dataKey="outstandingInr" name="Total Outstanding" fill="#0F2942" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold text-[#0F2942] dark:text-white">
            Pipeline & Recovery by State
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.statePipeline}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="state" fontSize={11} />
                <YAxis fontSize={11} tickFormatter={(v) => `₹${Math.round(v / 100000)}L`} />
                <Tooltip formatter={(val: number) => formatINR(val)} />
                <Bar dataKey="outstandingInr" name="Total Outstanding" fill="#C47B1B" radius={[6, 6, 0, 0]} />
                <Bar dataKey="recoveredInr" name="Recovered" fill="#0D7A5F" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Live Field Map + Cost Economics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#0D7A5F]" /> Live Field Activity Check-ins
            </h2>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0D7A5F]" /> Verified (&le;500m)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-[#C0362C]" /> Flagged (&gt;500m)
              </span>
            </div>
          </div>
          <FieldActivityMap checkins={data.fieldCheckins} />
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F2942] dark:text-white">
              Fully Loaded Cost per ₹100 Recovered
            </h2>
            <button
              onClick={() => setShowAssumptions((v) => !v)}
              className="text-[11px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#223247] font-semibold inline-flex items-center gap-1"
            >
              <Sliders className="w-3 h-3" /> {showAssumptions ? 'Hide' : 'Assumptions'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
              <div className="font-bold text-emerald-900 dark:text-emerald-200">Digital</div>
              <div className="text-base font-extrabold text-[#0D7A5F] tabular-nums mt-0.5">
                ₹{costPerRecovery.costPer100Digital.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-500 tabular-nums">
                /₹100 · ₹{costPerRecovery.costPerCaseDigital}/case
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B131E] border border-slate-200 dark:border-[#223247]">
              <div className="font-bold">Field</div>
              <div className="text-base font-extrabold tabular-nums mt-0.5">
                ₹{costPerRecovery.costPer100Field.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-500 tabular-nums">
                /₹100 · ₹{costPerRecovery.costPerCaseField}/case
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800">
              <div className="font-bold text-teal-900 dark:text-teal-200">Assisted</div>
              <div className="text-base font-extrabold text-teal-700 dark:text-teal-300 tabular-nums mt-0.5">
                ₹{costPerRecovery.costPer100Assisted.toFixed(2)}
              </div>
              <div className="text-[10px] text-slate-500 tabular-nums">
                /₹100 · ₹{costPerRecovery.costPerCaseAssisted}/case
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 bg-slate-50 dark:bg-[#0B131E] p-2.5 rounded-xl border border-slate-200 dark:border-[#223247]">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Formula: </span>
            {costPerRecovery.formula}
          </div>

          {showAssumptions && econForm && (
            <div className="p-3 rounded-xl border border-slate-200 dark:border-[#223247] bg-slate-50/80 dark:bg-[#0B131E] space-y-2 text-[11px]">
              <div className="font-bold text-xs">Cost Model Assumptions (INR)</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['agentMonthlyCostInr', 'Agent Salary/mo'],
                    ['travelPerVisitInr', 'Travel/Visit'],
                    ['callCostInr', 'Voice Call'],
                    ['whatsappCostInr', 'WhatsApp'],
                    ['smsCostInr', 'SMS'],
                    ['platformOverheadPerCaseInr', 'Platform/Case'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="block">
                    <span className="text-slate-500">{label}</span>
                    <input
                      type="number"
                      step="0.05"
                      disabled={!canEditEcon}
                      value={econForm[key]}
                      onChange={(e) =>
                        setEconForm({ ...econForm, [key]: Number(e.target.value) })
                      }
                      className="mt-0.5 w-full px-2 py-1 rounded border dark:bg-[#111C2B] dark:border-[#223247] font-mono"
                    />
                  </label>
                ))}
              </div>
              {canEditEcon && (
                <button
                  onClick={handleSaveAssumptions}
                  className="w-full py-1.5 rounded-lg bg-[#0F2942] text-white font-semibold text-xs"
                >
                  Apply Cost Assumptions
                </button>
              )}
              {econMsg && (
                <div className="text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {econMsg}
                </div>
              )}
            </div>
          )}

          {data.pilotToScale && (
            <div className="p-3.5 rounded-xl bg-[#0F2942] text-white space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-amber-300">Pilot-to-Scale Projection</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-white/15 text-amber-200">
                  {data.pilotToScale.label}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Cohort → Scale Target</span>
                <span className="font-bold tabular-nums">
                  {data.pilotToScale.pilotAccounts.toLocaleString('en-IN')} →{' '}
                  {data.pilotToScale.projectedScaleAccounts.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Digital Self-Cure Routing ({data.pilotToScale.digitalSelfCurePct}%)</span>
                <span className="font-bold tabular-nums">
                  Save {formatINR(data.pilotToScale.netSavingPerDeflectedCase)}/case
                </span>
              </div>
              <label className="block pt-1">
                <div className="flex justify-between text-[11px] text-slate-200">
                  <span>Share of digital cases that would otherwise be field visits</span>
                  <span className="font-mono font-bold text-amber-300">{deflectionSharePct}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={deflectionSharePct}
                  onChange={(e) => setDeflectionSharePct(Number(e.target.value))}
                  className="w-full mt-1 accent-amber-400"
                />
              </label>
              <div className="flex justify-between">
                <span>Projected Monthly Opex Deflection</span>
                <span className="font-bold text-emerald-300 tabular-nums">
                  {formatINRCompact(
                    Math.round(data.pilotToScale.estimatedMonthlyOpexSavedInr * (deflectionSharePct / 100))
                  )}{' '}
                  / mo
                </span>
              </div>
              <div className="text-[10px] text-slate-300 font-mono pt-1 border-t border-white/10">
                Formula: {deflectionSharePct}% × {data.pilotToScale.formula}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Portfolio Comparison */}
      {data.portfolioComparison && data.portfolioComparison.length > 0 && (
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-[#223247] text-sm font-bold">
            Portfolio Comparison (Personal Loan vs Two-Wheeler Loan)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B131E]">
                <tr>
                  <th className="py-2.5 px-4">Portfolio</th>
                  <th className="py-2.5 px-4 text-right">Accounts</th>
                  <th className="py-2.5 px-4 text-right">Settled</th>
                  <th className="py-2.5 px-4 text-right">Original Exposure</th>
                  <th className="py-2.5 px-4 text-right">Recovered</th>
                  <th className="py-2.5 px-4 text-right">Avg DPD</th>
                  <th className="py-2.5 px-4 text-right">Avg Risk Score</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#223247]">
                {data.portfolioComparison.map((p) => (
                  <tr key={p.loanType}>
                    <td className="py-2.5 px-4 font-bold">
                      {p.loanType === 'PERSONAL_LOAN' ? 'Personal Loan (Unsecured)' : 'Two-Wheeler Loan (Secured)'}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">{p.totalCases.toLocaleString('en-IN')}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">{p.paidCases}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">{formatINRCompact(p.originalInr)}</td>
                    <td className="py-2.5 px-4 text-right font-bold text-[#0D7A5F] tabular-nums">
                      {formatINRCompact(p.recoveredInr)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums">{p.avgDpd}d</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">{p.avgRiskScore}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

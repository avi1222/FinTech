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
import { Activity, ShieldCheck, IndianRupee, TrendingUp, MapPin } from 'lucide-react';
import { apiFetch, getStoredToken } from '../../lib/api';
import { formatINR, formatINRCompact } from '../../lib/format';
import { FieldActivityMap, type FieldCheckinPoint } from '../../components/maps/FieldActivityMap';
import { SkeletonCard } from '../../components/ui/Skeleton';
import { ErrorBanner } from '../../components/ui/EmptyState';

interface DashboardData {
  kpi: {
    totalCases: number;
    paidCases: number;
    collectionRate: number;
    recoveredInr: number;
    outstandingInr: number;
    disputedCount: number;
    escalatedCount: number;
    hardshipCount: number;
    promiseKeptRate: number;
    resolvedPtps: number;
    activePtps: number;
    complianceViolationsBlocked: number;
    complianceRate: number;
  };
  costPerRecovery: {
    totalCostInr: number;
    fieldCostInr: number;
    digitalCostInr: number;
    costPerRecoveryPct: number;
    digitalRecoveredInr: number;
    fieldRecoveredInr: number;
    digitalCount: number;
    fieldCount: number;
    visitCount: number;
    nudgeCount: number;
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
    estimatedMonthlyOpexSavedInr: number;
  };
}

export function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [liveEvents, setLiveEvents] = useState(0);

  const loadDashboard = async () => {
    setError(null);
    try {
      const res = await apiFetch<DashboardData>('/api/dashboard/overview');
      setData(res);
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
            {kpi.collectionRate}% collection rate ({kpi.paidCases} settled)
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Active Outstanding</span>
            <TrendingUp className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold text-[#0F2942] dark:text-white tabular-nums mt-1">
            {formatINRCompact(kpi.outstandingInr)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {kpi.escalatedCount} escalated · {kpi.disputedCount} disputed · {kpi.hardshipCount} hardship
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Promise Kept Rate</span>
            <Activity className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-extrabold text-[#0F2942] dark:text-white tabular-nums mt-1">
            {kpi.promiseKeptRate}%
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            {kpi.resolvedPtps} resolved · {kpi.activePtps} active promises
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Cost per Recovery</span>
            <ShieldCheck className="w-4 h-4 text-[#0D7A5F]" />
          </div>
          <div className="text-2xl font-extrabold text-[#0D7A5F] tabular-nums mt-1">
            {costPerRecovery.costPerRecoveryPct}%
          </div>
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
            Spend {formatINR(costPerRecovery.totalCostInr)} · {kpi.complianceViolationsBlocked} violations blocked
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold text-[#0F2942] dark:text-white">
            Ageing by DPD Bucket (Outstanding INR)
          </h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.ageing}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="bucket" fontSize={12} />
                <YAxis fontSize={11} tickFormatter={(v) => `₹${Math.round(v / 100000)}L`} />
                <Tooltip formatter={(val: number) => formatINR(val)} />
                <Bar dataKey="outstandingInr" name="Outstanding" fill="#0F2942" radius={[6, 6, 0, 0]} />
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
                <Bar dataKey="outstandingInr" name="Outstanding" fill="#C47B1B" radius={[6, 6, 0, 0]} />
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

        <div className="lg:col-span-5 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-4">
          <h2 className="text-sm font-bold text-[#0F2942] dark:text-white">
            Channel Cost-per-Recovery Economics
          </h2>
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
              <div className="flex justify-between font-bold text-emerald-900 dark:text-emerald-200">
                <span>Digital Self-Cure ({costPerRecovery.nudgeCount} nudges)</span>
                <span className="tabular-nums">{formatINR(costPerRecovery.digitalCostInr)} cost</span>
              </div>
              <div className="text-[11px] text-emerald-800 dark:text-emerald-300 mt-1 tabular-nums">
                Recovered {formatINR(costPerRecovery.digitalRecoveredInr)} across {costPerRecovery.digitalCount} UPI settlements
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E] border border-slate-200 dark:border-[#223247]">
              <div className="flex justify-between font-bold">
                <span>Field & Voice ({costPerRecovery.visitCount} visits)</span>
                <span className="tabular-nums">{formatINR(costPerRecovery.fieldCostInr)} cost</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                Recovered {formatINR(costPerRecovery.fieldRecoveredInr)} across {costPerRecovery.fieldCount} spot/assisted collections
              </div>
            </div>
          </div>

          {data.pilotToScale && (
            <div className="p-3.5 rounded-xl bg-[#0F2942] text-white space-y-1.5 text-xs">
              <div className="font-bold text-amber-300">Executive Pilot-to-Scale Projection</div>
              <div className="flex justify-between">
                <span>Pilot Cohort</span>
                <span className="font-bold tabular-nums">
                  {data.pilotToScale.pilotAccounts.toLocaleString('en-IN')} accounts
                </span>
              </div>
              <div className="flex justify-between">
                <span>Bank-wide Scale Target</span>
                <span className="font-bold tabular-nums">
                  {data.pilotToScale.projectedScaleAccounts.toLocaleString('en-IN')} accounts
                </span>
              </div>
              <div className="flex justify-between">
                <span>Digital Self-Cure Routing</span>
                <span className="font-bold tabular-nums">{data.pilotToScale.digitalSelfCurePct}%</span>
              </div>
              <div className="flex justify-between">
                <span>Est. Monthly Field Opex Saved</span>
                <span className="font-bold text-emerald-300 tabular-nums">
                  {formatINRCompact(data.pilotToScale.estimatedMonthlyOpexSavedInr)} / mo
                </span>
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

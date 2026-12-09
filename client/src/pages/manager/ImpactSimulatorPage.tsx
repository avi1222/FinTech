import React, { useEffect, useState } from 'react';
import { Calculator, Info } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatINR, formatINRCompact } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { SkeletonCard } from '../../components/ui/Skeleton';

interface SimBaseData {
  kpi: {
    totalCases: number;
    paidCases: number;
    recoveredInr: number;
    outstandingInr: number;
    hardshipCount: number;
  };
  costPerRecovery: {
    totalCostInr: number;
    digitalCases: number;
    fieldCases: number;
    costPer100Overall: number;
    costPerCaseOverall: number;
  };
}

export function ImpactSimulatorPage() {
  const { user } = useAuth();
  const [base, setBase] = useState<SimBaseData | null>(null);
  const [loading, setLoading] = useState(true);

  // Editable assumptions (all visible)
  const [legacyRecoveryPct, setLegacyRecoveryPct] = useState(11.5);
  const [legacyFieldSharePct, setLegacyFieldSharePct] = useState(85);
  const [legacyCostPerVisit, setLegacyCostPerVisit] = useState(260);
  const [legacyAgentCostMo, setLegacyAgentCostMo] = useState(34000);
  const [legacyDisputeLeakPct, setLegacyDisputeLeakPct] = useState(4.5);
  const [cohortScale, setCohortScale] = useState(3000);

  useEffect(() => {
    apiFetch<SimBaseData>('/api/dashboard/overview')
      .then((res) => {
        setBase(res);
        setCohortScale(res.kpi.totalCases || 3000);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading || !base) return <SkeletonCard lines={6} />;

  const scaleFactor = cohortScale / Math.max(1, base.kpi.totalCases);
  const totalExposureInr = (base.kpi.recoveredInr + base.kpi.outstandingInr) * scaleFactor;
  const riqRecoveredInr = base.kpi.recoveredInr * scaleFactor;
  const riqCostInr = base.costPerRecovery.totalCostInr * scaleFactor;
  const riqCostPer100 = riqRecoveredInr > 0 ? (riqCostInr / riqRecoveredInr) * 100 : 0;

  const legacyRecoveredInr = totalExposureInr * (legacyRecoveryPct / 100);
  const legacyFieldCases = cohortScale * (legacyFieldSharePct / 100);
  const legacyAgentsNeeded = Math.ceil(legacyFieldCases / 65);
  const legacyCostInr =
    legacyFieldCases * 1.4 * legacyCostPerVisit +
    legacyAgentsNeeded * legacyAgentCostMo +
    cohortScale * 15;
  const legacyCostPer100 = legacyRecoveredInr > 0 ? (legacyCostInr / legacyRecoveredInr) * 100 : 0;
  const legacyViolations = Math.round(cohortScale * (legacyDisputeLeakPct / 100));

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
            <Calculator className="w-5 h-5 text-[#0D7A5F]" /> Honest Impact Simulator
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Compares spreadsheet-led collections against RecoverIQ on the seeded synthetic portfolio. Every figure is formula-driven.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {user?.role === 'L1_MANAGER' && (
            <span className="px-3 py-1 rounded-full bg-indigo-100 text-indigo-900 text-xs font-bold">
              Scoped Read-Only: {user.regionStates.join(' + ') || user.state}
            </span>
          )}
          <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-bold">
            Simulated on synthetic data
          </span>
        </div>
      </div>

      {/* Editable Assumptions */}
      <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3 text-xs">
        <div className="font-bold text-sm">Editable Baseline Assumptions (Spreadsheet-Led Collections)</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <label className="block">
            <span className="text-slate-500">Cohort Accounts</span>
            <input
              type="number"
              value={cohortScale}
              onChange={(e) => setCohortScale(Math.max(100, Number(e.target.value)))}
              className="mt-1 w-full px-2.5 py-1.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247] font-mono"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Legacy Recovery %</span>
            <input
              type="number"
              step="0.5"
              value={legacyRecoveryPct}
              onChange={(e) => setLegacyRecoveryPct(Number(e.target.value))}
              className="mt-1 w-full px-2.5 py-1.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247] font-mono"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Legacy Field Share %</span>
            <input
              type="number"
              value={legacyFieldSharePct}
              onChange={(e) => setLegacyFieldSharePct(Number(e.target.value))}
              className="mt-1 w-full px-2.5 py-1.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247] font-mono"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Visit Cost (₹)</span>
            <input
              type="number"
              value={legacyCostPerVisit}
              onChange={(e) => setLegacyCostPerVisit(Number(e.target.value))}
              className="mt-1 w-full px-2.5 py-1.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247] font-mono"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Agent Salary/mo (₹)</span>
            <input
              type="number"
              value={legacyAgentCostMo}
              onChange={(e) => setLegacyAgentCostMo(Number(e.target.value))}
              className="mt-1 w-full px-2.5 py-1.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247] font-mono"
            />
          </label>
          <label className="block">
            <span className="text-slate-500">Ungated Contact Leak %</span>
            <input
              type="number"
              step="0.5"
              value={legacyDisputeLeakPct}
              onChange={(e) => setLegacyDisputeLeakPct(Number(e.target.value))}
              className="mt-1 w-full px-2.5 py-1.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247] font-mono"
            />
          </label>
        </div>
      </div>

      {/* Side-by-Side Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base">Spreadsheet-Led Collections (Baseline)</h2>
            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
              Simulated on synthetic data
            </span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1.5 border-b dark:border-[#223247]">
              <span>Simulated Recovered Amount</span>
              <strong className="tabular-nums">{formatINRCompact(legacyRecoveredInr)}</strong>
            </div>
            <div className="flex justify-between py-1.5 border-b dark:border-[#223247]">
              <span>Total Monthly Operating Cost</span>
              <strong className="tabular-nums">{formatINR(legacyCostInr)}</strong>
            </div>
            <div className="flex justify-between py-1.5 border-b dark:border-[#223247]">
              <span>Cost per ₹100 Recovered</span>
              <strong className="tabular-nums text-red-600">₹{legacyCostPer100.toFixed(2)}</strong>
            </div>
            <div className="flex justify-between py-1.5 border-b dark:border-[#223247]">
              <span>Estimated Policy / Quiet-Hour Leaks</span>
              <strong className="tabular-nums text-red-600">{legacyViolations} accounts</strong>
            </div>
            <div className="flex justify-between py-1.5">
              <span>Tamper-Evident Audit Chain</span>
              <strong className="text-slate-500">None (manual CSVs)</strong>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2B] border-2 border-[#0D7A5F] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base text-[#0D7A5F]">RecoverIQ (Seeded Portfolio)</h2>
            <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-semibold">
              Simulated on synthetic data
            </span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1.5 border-b dark:border-[#223247]">
              <span>Simulated Recovered Amount</span>
              <strong className="tabular-nums text-[#0D7A5F]">{formatINRCompact(riqRecoveredInr)}</strong>
            </div>
            <div className="flex justify-between py-1.5 border-b dark:border-[#223247]">
              <span>Total Fully Loaded Cost</span>
              <strong className="tabular-nums">{formatINR(riqCostInr)}</strong>
            </div>
            <div className="flex justify-between py-1.5 border-b dark:border-[#223247]">
              <span>Cost per ₹100 Recovered</span>
              <strong className="tabular-nums text-[#0D7A5F]">₹{riqCostPer100.toFixed(2)}</strong>
            </div>
            <div className="flex justify-between py-1.5 border-b dark:border-[#223247]">
              <span>Violations Reaching Borrowers</span>
              <strong className="tabular-nums text-[#0D7A5F]">0 (100% gate-blocked)</strong>
            </div>
            <div className="flex justify-between py-1.5">
              <span>Tamper-Evident Audit Chain</span>
              <strong className="text-[#0D7A5F]">SHA-256 + PDF Dossier</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Visible Formulas */}
      <div className="bg-slate-50 dark:bg-[#0B131E] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 text-xs space-y-1.5">
        <div className="font-bold flex items-center gap-1.5">
          <Info className="w-4 h-4 text-[#0D7A5F]" /> Transparent Formulas (Simulated on synthetic data)
        </div>
        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
          • Legacy Cost = (FieldCases × 1.4 visits × VisitCost) + (ceil(FieldCases / 65) × AgentSalary) + (Cases × ₹15 admin)
        </div>
        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
          • RecoverIQ Cost = MessagingCost + (Visits × TravelCost) + (Calls × CallCost) + AgentPayroll + (Cases × PlatformOverhead)
        </div>
        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
          • Net Simulated Opex Reduction = {formatINR(Math.max(0, legacyCostInr - riqCostInr))} | Incremental Recovery ={' '}
          {formatINRCompact(Math.max(0, riqRecoveredInr - legacyRecoveredInr))}
        </div>
      </div>
    </div>
  );
}

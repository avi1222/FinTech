import React, { useEffect, useState } from 'react';
import { Server, Layers, Gauge, Building2, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatINRCompact } from '../../lib/format';
import { SkeletonCard } from '../../components/ui/Skeleton';

interface ScaleOverview {
  tenant: {
    name: string;
    totalCases: number;
    totalRegions: number;
    totalBranches: number;
  };
  portfolios: Array<{
    portfolio: string;
    casesCount: number;
    paidCount: number;
    outstandingInr: number;
    recoveredInr: number;
  }>;
  regions: Array<{
    region: string;
    casesCount: number;
    paidCount: number;
    outstandingInr: number;
    recoveredInr: number;
    agentsCount: number;
    branches: Array<{
      branch: string;
      casesCount: number;
      paidCount: number;
      agentsCount: number;
    }>;
  }>;
  architecture: {
    currentStack: Array<{ layer: string; tech: string; role: string }>;
    productionPath: Array<{ layer: string; tech: string; role: string }>;
  };
  rolloutStages: Array<{ stage: string; timeline: string; scope: string }>;
  loadTestReport: {
    measuredAt: string;
    dataset: {
      casesCount: number;
      auditChainEntries: number;
      auditChainValid: boolean;
      auditVerifySingleRunMs: number;
    };
    hardware: {
      platform: string;
      cpuModel: string;
      cpuCores: number;
      memoryGb: number;
      nodeVersion: string;
    };
    endpoints: Array<{
      name: string;
      totalRequests: number;
      concurrency: number;
      okCount: number;
      errorCount: number;
      throughputRps: number;
      p50Ms: number;
      p95Ms: number;
      p99Ms: number;
    }>;
  } | null;
}

export function ScalePage() {
  const [data, setData] = useState<ScaleOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<ScaleOverview>('/api/scale/overview')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) return <SkeletonCard lines={6} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
            <Server className="w-5 h-5 text-[#0D7A5F]" /> Enterprise Scale, Hierarchy &amp; Load Benchmark
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tenant → Portfolio → Region → Branch rollup plus production architecture and measured 10,500-case benchmark.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold">
          {data.tenant.name}
        </span>
      </div>

      {/* Hierarchy: Tenant -> Portfolio -> Region -> Branch */}
      <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#0D7A5F]" /> Multi-Level Hierarchy Rollup
          </h2>
          <span className="text-xs text-slate-500">
            1 Tenant · {data.portfolios.length} Portfolios · {data.tenant.totalRegions} Regions · {data.tenant.totalBranches} Branches
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {data.portfolios.map((p) => (
            <div key={p.portfolio} className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E] border dark:border-[#223247]">
              <div className="font-bold">
                Portfolio: {p.portfolio === 'PERSONAL_LOAN' ? 'Personal Loan (Unsecured)' : 'Two-Wheeler (Secured)'}
              </div>
              <div className="text-slate-500 mt-1 tabular-nums">
                {p.casesCount.toLocaleString('en-IN')} accounts · {p.paidCount} settled · Recovered {formatINRCompact(p.recoveredInr)}
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {data.regions.map((r) => (
            <div key={r.region} className="p-3 rounded-xl border border-slate-200 dark:border-[#223247] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm">{r.region}</span>
                <span className="text-[11px] font-mono text-[#0D7A5F] font-semibold">
                  {r.casesCount} cases
                </span>
              </div>
              <div className="space-y-1">
                {r.branches.map((b) => (
                  <div key={b.branch} className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span>Branch: {b.branch}</span>
                    <span className="tabular-nums">{b.casesCount} cases ({b.agentsCount} agents)</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Architecture Diagram: Current vs Production Path */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-600" /> Current Prototype Stack (Zero Paid Keys)
          </h2>
          <div className="space-y-2 text-xs">
            {data.architecture.currentStack.map((item) => (
              <div key={item.layer} className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B131E] border dark:border-[#223247]">
                <div className="font-bold">{item.layer}: {item.tech}</div>
                <div className="text-slate-500 mt-0.5">{item.role}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#0D7A5F]" /> Production Scale Path (Adapter Drop-In)
          </h2>
          <div className="space-y-2 text-xs">
            {data.architecture.productionPath.map((item) => (
              <div key={item.layer} className="p-2.5 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800">
                <div className="font-bold text-[#0F2942] dark:text-emerald-300">{item.layer}: {item.tech}</div>
                <div className="text-slate-600 dark:text-slate-300 mt-0.5">{item.role}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3-Stage Rollout */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        {data.rolloutStages.map((s) => (
          <div key={s.stage} className="bg-[#0F2942] text-white rounded-2xl p-4 space-y-1.5">
            <div className="text-amber-300 font-bold">{s.stage}</div>
            <div className="text-[11px] text-slate-300 font-mono">{s.timeline}</div>
            <p className="text-slate-100 leading-relaxed">{s.scope}</p>
          </div>
        ))}
      </div>

      {/* Real Measured Load Test Report */}
      {data.loadTestReport && (
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Gauge className="w-4 h-4 text-[#0D7A5F]" /> Measured Load Test ({data.loadTestReport.dataset.casesCount.toLocaleString('en-IN')} Cases · {data.loadTestReport.dataset.auditChainEntries.toLocaleString('en-IN')} Audit Rows)
            </h2>
            <span className="text-[11px] font-mono text-slate-500">
              Run: {formatDateTime(data.loadTestReport.measuredAt)} · {data.loadTestReport.hardware.cpuModel} ({data.loadTestReport.hardware.cpuCores}c, {data.loadTestReport.hardware.memoryGb}GB)
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B131E]">
                <tr>
                  <th className="py-2 px-3">Endpoint</th>
                  <th className="py-2 px-3 text-right">Requests (Conc)</th>
                  <th className="py-2 px-3 text-right">Errors</th>
                  <th className="py-2 px-3 text-right">Throughput</th>
                  <th className="py-2 px-3 text-right">p50</th>
                  <th className="py-2 px-3 text-right">p95</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#223247]">
                {data.loadTestReport.endpoints.map((ep) => (
                  <tr key={ep.name}>
                    <td className="py-2 px-3 font-mono font-semibold">{ep.name}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{ep.totalRequests} ({ep.concurrency})</td>
                    <td className="py-2 px-3 text-right tabular-nums text-[#0D7A5F] font-bold">{ep.errorCount}</td>
                    <td className="py-2 px-3 text-right tabular-nums font-bold">{ep.throughputRps} req/s</td>
                    <td className="py-2 px-3 text-right tabular-nums">{ep.p50Ms} ms</td>
                    <td className="py-2 px-3 text-right tabular-nums">{ep.p95Ms} ms</td>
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

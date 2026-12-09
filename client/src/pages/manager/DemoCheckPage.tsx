import React, { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { SkeletonCard } from '../../components/ui/Skeleton';

interface SelfCheckItem {
  id: string;
  label: string;
  passed: boolean;
  durationMs: number;
  detail: string;
}

interface SelfCheckReport {
  ok: boolean;
  passedCount: number;
  totalCount: number;
  totalDurationMs: number;
  checkedAt: string;
  checks: SelfCheckItem[];
}

export function DemoCheckPage() {
  const [report, setReport] = useState<SelfCheckReport | null>(null);
  const [loading, setLoading] = useState(true);

  const runCheck = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<SelfCheckReport>('/api/demo/self-check');
      setReport(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runCheck();
  }, []);

  if (loading && !report) return <SkeletonCard lines={8} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#0D7A5F]" /> Executive Pre-Demo Self-Check
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Verifies all 12 critical RecoverIQ invariants live against the current SQLite ledger.
          </p>
        </div>
        <button
          onClick={runCheck}
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Re-run 12 Checks
        </button>
      </div>

      {report && (
        <>
          <div
            className={`p-4 rounded-2xl border flex items-center justify-between text-sm font-bold ${
              report.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <span>
              {report.ok
                ? `ALL ${report.passedCount}/${report.totalCount} CRITICAL CHECKS PASSED`
                : `${report.passedCount}/${report.totalCount} CHECKS PASSED — ACTION REQUIRED`}
            </span>
            <span className="font-mono text-xs">{report.totalDurationMs} ms total</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {report.checks.map((c) => (
              <div
                key={c.id}
                className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 flex items-start gap-3"
              >
                {c.passed ? (
                  <CheckCircle2 className="w-5 h-5 text-[#0D7A5F] shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs text-[#0F2942] dark:text-white">
                      {c.label}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      {c.durationMs} ms
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{c.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Upload, Download, Search, FileSpreadsheet, CheckCircle2, AlertTriangle, ArrowUpDown } from 'lucide-react';
import { apiFetch, getStoredToken } from '../../lib/api';
import { formatDateTime, formatINR } from '../../lib/format';
import { ChannelBadge, RiskScorePill, StatusBadge } from '../../components/ui/Badge';
import { SkeletonTable } from '../../components/ui/Skeleton';
import { ErrorBanner } from '../../components/ui/EmptyState';
import type { MaskedCase } from '../../types';

interface IntakeReport {
  batchId: string;
  filename: string;
  totalRows: number;
  loaded: number;
  duplicatesSkipped: number;
  errorsCount: number;
  duplicates: Array<{ row: number; account_no: string; reason: string }>;
  errors: Array<{ row: number; message: string }>;
}

export function CasesIntakePage() {
  const [searchParams] = useSearchParams();
  const [cases, setCases] = useState<MaskedCase[]>([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [status, setStatus] = useState('ALL');
  const [dpdBucket, setDpdBucket] = useState('ALL');
  const [channel, setChannel] = useState(() => searchParams.get('channel') || 'ALL');
  const [sort, setSort] = useState('priority_desc');

  useEffect(() => {
    const qSearch = searchParams.get('search');
    const qChannel = searchParams.get('channel');
    if (qSearch !== null) setSearch(qSearch);
    if (qChannel !== null) setChannel(qChannel);
  }, [searchParams]);

  const [uploading, setUploading] = useState(false);
  const [intakeReport, setIntakeReport] = useState<IntakeReport | null>(null);

  const loadCases = async (page = 1) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
        status,
        dpdBucket,
        channel,
        sort,
      });
      if (search.trim()) params.set('search', search.trim());
      const res = await apiFetch<{
        cases: MaskedCase[];
        pagination: { page: number; total: number; totalPages: number };
      }>(`/api/cases?${params.toString()}`);
      setCases(res.cases);
      setPagination(res.pagination);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCases(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, dpdBucket, channel, sort]);

  const handleCsvUpload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const report = await apiFetch<IntakeReport>('/api/intake/csv', {
        method: 'POST',
        body: formData,
      });
      setIntakeReport(report);
      await loadCases(1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadSample = async () => {
    const token = getStoredToken();
    const res = await fetch('/api/intake/sample-csv', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'overdue_intake_sample.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white">
            Cases Queue & CSV Intake
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ranked by Priority (Risk × Value × Contactability × Policy) · {pagination.total.toLocaleString('en-IN')} accounts
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleDownloadSample}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Sample CSV (with dupes)
          </button>
          <label className="cursor-pointer px-4 py-2 rounded-xl bg-[#0D7A5F] hover:bg-[#149A79] text-white text-xs font-semibold flex items-center gap-1.5">
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? 'Ingesting...' : 'Upload Intake CSV'}</span>
            <input
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleCsvUpload(file);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {intakeReport && (
        <div className="bg-white dark:bg-[#111C2B] border border-emerald-300 dark:border-emerald-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">
              <FileSpreadsheet className="w-4 h-4" />
              <span>Intake Dedupe Report — {intakeReport.filename}</span>
            </div>
            <button
              onClick={() => setIntakeReport(null)}
              className="text-xs text-slate-500 hover:text-slate-800"
            >
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
              <div className="text-slate-500">Total Rows</div>
              <div className="text-lg font-bold tabular-nums">{intakeReport.totalRows}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
              <div className="text-emerald-700 dark:text-emerald-300">Loaded</div>
              <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {intakeReport.loaded}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40">
              <div className="text-amber-700 dark:text-amber-300">Duplicates Skipped</div>
              <div className="text-lg font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                {intakeReport.duplicatesSkipped}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40">
              <div className="text-red-700 dark:text-red-300">Row Errors</div>
              <div className="text-lg font-bold text-red-700 dark:text-red-300 tabular-nums">
                {intakeReport.errorsCount}
              </div>
            </div>
          </div>
          {intakeReport.duplicates.length > 0 && (
            <div className="text-xs space-y-1">
              <div className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Skipped Duplicates:
              </div>
              <div className="max-h-28 overflow-y-auto space-y-1 text-slate-600 dark:text-slate-300">
                {intakeReport.duplicates.map((d, idx) => (
                  <div key={idx}>
                    Row {d.row} ({d.account_no}): {d.reason}
                  </div>
                ))}
              </div>
            </div>
          )}
          {intakeReport.errors.length > 0 && (
            <div className="text-xs space-y-1">
              <div className="font-semibold text-red-700 dark:text-red-300 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Validation Errors:
              </div>
              {intakeReport.errors.map((e, idx) => (
                <div key={idx} className="text-red-600 dark:text-red-400">
                  Row {e.row}: {e.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadCases(1)}
            placeholder="Search borrower, city, pin..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-xs"
          />
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-xs"
        >
          <option value="ALL">All Statuses</option>
          <option value="OVERDUE">Overdue</option>
          <option value="PROMISED">Promised</option>
          <option value="PAYMENT_PENDING">Payment Pending</option>
          <option value="PAID">Paid</option>
          <option value="DISPUTED">Disputed</option>
          <option value="ESCALATED">Escalated</option>
          <option value="RESTRUCTURE">Restructure</option>
        </select>
        <select
          value={dpdBucket}
          onChange={(e) => setDpdBucket(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-xs"
        >
          <option value="ALL">All DPD Buckets</option>
          <option value="0-30">0-30 Days</option>
          <option value="31-60">31-60 Days</option>
          <option value="61-90">61-90 Days</option>
          <option value="90+">90+ Days</option>
        </select>
        <select
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-xs"
        >
          <option value="ALL">All Channels</option>
          <option value="FIELD">Field Track</option>
          <option value="DIGITAL">Digital Self-Cure</option>
          <option value="ASSISTED_RESTRUCTURE">Assisted / Restructure</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-xs font-semibold"
        >
          <option value="priority_desc">Sort: Priority Rank</option>
          <option value="risk_desc">Sort: Risk Score</option>
          <option value="overdue_desc">Sort: Overdue Now</option>
          <option value="amount_desc">Sort: Total Outstanding</option>
          <option value="dpd_desc">Sort: DPD</option>
          <option value="updated_desc">Sort: Recently Updated</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => loadCases(1)} />}

      {loading ? (
        <SkeletonTable rows={8} />
      ) : (
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B131E] border-b border-slate-200 dark:border-[#223247]">
                <tr>
                  <th className="py-3 px-3 font-semibold">
                    <button onClick={() => setSort('priority_desc')} className="inline-flex items-center gap-1 hover:underline">
                      Priority <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold">Borrower / Account</th>
                  <th className="py-3 px-3 font-semibold">City / Pin</th>
                  <th className="py-3 px-3 font-semibold text-right">
                    <button onClick={() => setSort('overdue_desc')} className="inline-flex items-center gap-1 hover:underline">
                      Overdue Now <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold text-right">
                    <button onClick={() => setSort('dpd_desc')} className="inline-flex items-center gap-1 hover:underline">
                      DPD <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold">
                    <button onClick={() => setSort('risk_desc')} className="inline-flex items-center gap-1 hover:underline">
                      Risk & Top 3 Reasons <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-semibold">Next Best Action</th>
                  <th className="py-3 px-3 font-semibold">Channel / Status</th>
                  <th className="py-3 px-3 font-semibold">
                    <button onClick={() => setSort('updated_desc')} className="inline-flex items-center gap-1 hover:underline">
                      Updated <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#223247]">
                {cases.map((c, idx) => {
                  const rank = (pagination.page - 1) * 20 + idx + 1;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-3 tabular-nums">
                        <div className="font-extrabold text-[#0F2942] dark:text-white">#{rank}</div>
                        <div className="text-[11px] font-semibold text-[#0D7A5F]">
                          P {Math.round(c.priorityScore)}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <Link
                          to={`/cases/${c.id}`}
                          className="font-semibold text-[#0F2942] dark:text-emerald-300 hover:underline"
                        >
                          {c.borrowerName}
                        </Link>
                        <div className="text-[11px] font-mono text-slate-500">
                          {c.accountNoMasked} · {c.id}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div>{c.city}, {c.state}</div>
                        <div className="text-[11px] font-mono text-slate-500">{c.pincode}</div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {formatINR(c.overdueAmount)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Total: {formatINR(c.outstandingAmount)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums">
                        <span className="font-semibold">{c.dpd}d</span>
                        <div className="text-[11px] text-slate-500">{c.dpdBucket}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-start gap-2">
                          <RiskScorePill score={c.riskScore} />
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 max-w-[220px] space-y-0.5">
                            {c.riskReasons.slice(0, 3).map((r) => (
                              <div key={r.code} className="truncate">
                                {r.label}
                              </div>
                            ))}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[240px]">
                        <div
                          className="font-semibold text-[#0F2942] dark:text-slate-100"
                          title={`${c.nextBestAction?.action || 'Review account'} — ${(c.nextBestAction?.reasons || []).join(' | ')}`}
                        >
                          {c.nextBestAction?.action || 'Review account'}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {c.nextBestAction?.timing || ''}
                        </div>
                        {c.nextBestAction?.reasons?.[0] && (
                          <details className="mt-0.5 text-[10px] text-slate-500">
                            <summary
                              className="cursor-pointer truncate hover:text-slate-700 dark:hover:text-slate-200"
                              title={c.nextBestAction.reasons.join(' · ')}
                            >
                              {c.nextBestAction.reasons[0]}
                            </summary>
                            <ul className="mt-1 space-y-0.5 pl-3 list-disc text-slate-600 dark:text-slate-300">
                              {c.nextBestAction.reasons.map((r, idx) => (
                                <li key={idx}>{r}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </td>
                      <td className="py-3 px-3 space-y-1">
                        <div>
                          <ChannelBadge channel={c.channel} />
                        </div>
                        <div>
                          <StatusBadge status={c.status} />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-500 whitespace-nowrap">
                        {formatDateTime(c.updatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-slate-200 dark:border-[#223247] flex items-center justify-between text-xs">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total.toLocaleString('en-IN')} cases)
            </span>
            <div className="flex gap-2">
              <button
                disabled={pagination.page <= 1}
                onClick={() => loadCases(pagination.page - 1)}
                className="px-3 py-1.5 rounded-lg border disabled:opacity-40"
              >
                Previous
              </button>
              <button
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => loadCases(pagination.page + 1)}
                className="px-3 py-1.5 rounded-lg border disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

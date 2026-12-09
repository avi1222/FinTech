import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  FileSearch,
  AlertTriangle,
  Download,
  RotateCcw,
  Search,
  Loader2,
} from 'lucide-react';
import { apiFetch, getStoredToken } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';
import { SkeletonTable } from '../../components/ui/Skeleton';

interface AuditEntry {
  id: string;
  seq_no: number;
  created_at: string;
  actor_id: string;
  actor_name: string | null;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  before_json: string | null;
  after_json: string | null;
  ip_address: string | null;
  prev_hash: string;
  entry_hash: string;
}

interface VerifyResult {
  valid: boolean;
  totalChecked: number;
  durationMs: number;
  firstTamperedSeq: number | null;
  firstTamperedId: string | null;
  reason: string | null;
  expectedHash: string | null;
  actualHash: string | null;
}

export function AuditTrailPage() {
  const { user } = useAuth();
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, totalPages: 1 });
  const [availableActions, setAvailableActions] = useState<string[]>([]);
  const [verification, setVerification] = useState<VerifyResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [tamperMsg, setTamperMsg] = useState<string | null>(null);

  // Filters
  const [actionFilter, setActionFilter] = useState('ALL');
  const [caseFilter, setCaseFilter] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [includeLogins, setIncludeLogins] = useState(false);

  const buildParams = (page = 1) => {
    const params = new URLSearchParams({
      page: String(page),
      limit: '50',
    });
    if (actionFilter !== 'ALL') params.set('action', actionFilter);
    if (includeLogins) params.set('includeLogins', 'true');
    if (caseFilter.trim()) params.set('caseId', caseFilter.trim());
    if (actorFilter.trim()) params.set('actorId', actorFilter.trim());
    if (searchFilter.trim()) params.set('search', searchFilter.trim());
    if (fromDate) params.set('fromDate', fromDate);
    if (toDate) params.set('toDate', toDate);
    return params;
  };

  const loadAudit = async (page = 1) => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        logs: AuditEntry[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
        availableActions: string[];
        verification: VerifyResult;
      }>(`/api/audit?${buildParams(page).toString()}`);
      setLogs(res.logs);
      setPagination(res.pagination);
      setAvailableActions(res.availableActions);
      setVerification(res.verification);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAudit(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionFilter, fromDate, toDate, includeLogins]);

  const handleVerify = async () => {
    setVerifying(true);
    try {
      const res = await apiFetch<VerifyResult>('/api/audit/verify', { method: 'POST' });
      setVerification(res);
    } finally {
      setVerifying(false);
    }
  };

  const handleTamperDemo = async () => {
    const res = await apiFetch<{ message: string }>('/api/demo/tamper-audit', { method: 'POST' });
    setTamperMsg(res.message);
    await loadAudit(1);
  };

  const handleRestoreChain = async () => {
    const res = await apiFetch<{ message: string }>('/api/demo/restore-audit', { method: 'POST' });
    setTamperMsg(res.message);
    await loadAudit(1);
  };

  const handleExportCsv = async () => {
    const token = getStoredToken();
    const res = await fetch(`/api/audit/export.csv?${buildParams(1).toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'recoveriq_audit_trail.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
            <FileSearch className="w-5 h-5 text-[#0D7A5F]" /> Tamper-Evident Audit Hash Chain
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Append-only SHA-256 chained ledger ({pagination.total.toLocaleString('en-IN')} matching entries).
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          {user?.role === 'EXECUTIVE' && (
            <>
              <button
                onClick={handleTamperDemo}
                className="px-3.5 py-2 rounded-xl border border-red-300 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <AlertTriangle className="w-3.5 h-3.5" /> Demo: Tamper Row
              </button>
              {verification && !verification.valid && (
                <button
                  onClick={handleRestoreChain}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restore Chain
                </button>
              )}
            </>
          )}
          <button
            onClick={handleVerify}
            disabled={verifying}
            className="px-4 py-2 rounded-xl bg-[#0F2942] hover:bg-[#163756] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
          >
            {verifying ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            <span>{verifying ? 'Verifying Chain...' : 'Verify Integrity'}</span>
          </button>
        </div>
      </div>

      {tamperMsg && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
          {tamperMsg}
        </div>
      )}

      {verification && (
        <div
          className={`p-4 rounded-2xl border flex items-start justify-between gap-3 text-xs ${
            verification.valid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 border-red-300 text-red-900 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200'
          }`}
        >
          <div className="flex items-start gap-3">
            {verification.valid ? (
              <ShieldCheck className="w-5 h-5 text-[#0D7A5F] shrink-0 mt-0.5" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            )}
            <div>
              <div className="font-bold text-sm">
                {verification.valid
                  ? `Integrity Verified OK — ${verification.totalChecked.toLocaleString('en-IN')} entries checked in ${verification.durationMs} ms`
                  : `TAMPERING DETECTED at Sequence #${verification.firstTamperedSeq} (${verification.firstTamperedId}) after ${verification.totalChecked.toLocaleString('en-IN')} entries (${verification.durationMs} ms)`}
              </div>
              {!verification.valid && (
                <div className="mt-1 space-y-0.5 font-mono text-[11px]">
                  <div>Reason: {verification.reason}</div>
                  <div>Expected SHA-256: {verification.expectedHash}</div>
                  <div>Stored SHA-256: {verification.actualHash}</div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 text-xs">
        <div className="relative lg:col-span-2">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadAudit(1)}
            placeholder="Search action, entity, payload..."
            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B]"
          />
        </div>
        <input
          value={caseFilter}
          onChange={(e) => setCaseFilter(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && loadAudit(1)}
          placeholder="Case ID (e.g. case-0001)"
          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B]"
        />
        <input
          value={actorFilter}
          onChange={(e) => setActorFilter(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && loadAudit(1)}
          placeholder="Actor ID (e.g. exec-1)"
          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B]"
        />
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B]"
        >
          <option value="ALL">All Actions</option>
          {availableActions.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeLogins}
              onChange={(e) => setIncludeLogins(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Show logins</span>
          </label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From date"
            className="w-1/2 px-2 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B]"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To date"
            className="w-1/2 px-2 py-2 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B]"
          />
        </div>
      </div>

      {loading ? (
        <SkeletonTable rows={8} />
      ) : (
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B131E] border-b dark:border-[#223247]">
                <tr>
                  <th className="py-3 px-4">#</th>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Entity</th>
                  <th className="py-3 px-4">After Snapshot</th>
                  <th className="py-3 px-4">Entry Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-[#223247]">
                {logs.map((row) => {
                  const isTampered =
                    verification && !verification.valid && verification.firstTamperedSeq === row.seq_no;
                  return (
                    <tr
                      key={row.id}
                      className={
                        isTampered
                          ? 'bg-red-50 dark:bg-red-950/40'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                      }
                    >
                      <td className="py-3 px-4 font-mono font-bold">{row.seq_no}</td>
                      <td className="py-3 px-4 text-[11px] whitespace-nowrap">
                        {formatDateTime(row.created_at)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{row.actor_name || row.actor_id}</div>
                        <div className="text-[11px] text-slate-500">{row.actor_role}</div>
                      </td>
                      <td className="py-3 px-4 font-mono font-semibold text-[#0F2942] dark:text-emerald-300">
                        {row.action}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px]">
                        {row.entity_type}:{row.entity_id}
                      </td>
                      <td className="py-3 px-4 max-w-xs truncate font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {row.after_json || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                        {row.entry_hash.slice(0, 14)}…
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-slate-200 dark:border-[#223247] flex items-center justify-between text-xs">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total.toLocaleString('en-IN')} entries)
            </span>
            <div className="flex gap-2">
              <button
                disabled={pagination.page <= 1}
                onClick={() => loadAudit(pagination.page - 1)}
                className="px-3 py-1.5 rounded-lg border disabled:opacity-40"
              >
                Previous
              </button>
              <button
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => loadAudit(pagination.page + 1)}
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

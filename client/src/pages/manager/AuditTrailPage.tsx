import React, { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, FileSearch, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../../lib/api';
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
  firstTamperedSeq: number | null;
  firstTamperedId: string | null;
  reason: string | null;
  expectedHash: string | null;
  actualHash: string | null;
}

export function AuditTrailPage() {
  const { user } = useAuth();
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [verification, setVerification] = useState<VerifyResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [tamperMsg, setTamperMsg] = useState<string | null>(null);

  const loadAudit = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ logs: AuditEntry[]; verification: VerifyResult }>('/api/audit?limit=80');
      setLogs(res.logs);
      setVerification(res.verification);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAudit();
  }, []);

  const handleVerify = async () => {
    const res = await apiFetch<VerifyResult>('/api/audit/verify', { method: 'POST' });
    setVerification(res);
  };

  const handleTamperDemo = async () => {
    const res = await apiFetch<{ message: string }>('/api/demo/tamper-audit', { method: 'POST' });
    setTamperMsg(res.message);
    await loadAudit();
  };

  if (loading) return <SkeletonTable rows={8} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
            <FileSearch className="w-5 h-5 text-[#0D7A5F]" /> Tamper-Evident Audit Hash Chain
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Append-only SHA-256 hash-chained log of every PII unmask, rule change, payment, compliance block, and reassignment.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {user?.role === 'EXECUTIVE' && (
            <button
              onClick={handleTamperDemo}
              className="px-3.5 py-2 rounded-xl border border-red-300 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <AlertTriangle className="w-3.5 h-3.5" /> Demo: Tamper Audit Row
            </button>
          )}
          <button
            onClick={handleVerify}
            className="px-4 py-2 rounded-xl bg-[#0F2942] hover:bg-[#163756] text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <ShieldCheck className="w-4 h-4" /> Verify Integrity
          </button>
        </div>
      </div>

      {tamperMsg && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900">
          {tamperMsg} Click <strong>Verify Integrity</strong> to test cryptographic detection.
        </div>
      )}

      {verification && (
        <div
          className={`p-4 rounded-2xl border flex items-start gap-3 text-xs ${
            verification.valid
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 border-red-300 text-red-900 dark:bg-red-950/50 dark:border-red-800 dark:text-red-200'
          }`}
        >
          {verification.valid ? (
            <ShieldCheck className="w-5 h-5 text-[#0D7A5F] shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="font-bold text-sm">
              {verification.valid
                ? `Integrity Verified OK (${verification.totalChecked} hash-chained entries intact)`
                : `TAMPERING DETECTED at Sequence #${verification.firstTamperedSeq} (${verification.firstTamperedId})`}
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
      )}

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
                const isTampered = verification && !verification.valid && verification.firstTamperedSeq === row.seq_no;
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
      </div>
    </div>
  );
}

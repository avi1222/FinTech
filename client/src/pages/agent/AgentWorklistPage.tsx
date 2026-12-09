import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, ChevronRight, MapPin, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatINR } from '../../lib/format';
import { cacheWorklistCases, getCachedWorklistCases } from '../../lib/offlineQueue';
import { useOffline } from '../../context/OfflineContext';
import { ChannelBadge, RiskScorePill, StatusBadge } from '../../components/ui/Badge';
import { SkeletonCard } from '../../components/ui/Skeleton';
import { EmptyState, ErrorBanner } from '../../components/ui/EmptyState';
import type { MaskedCase } from '../../types';

export function AgentWorklistPage() {
  const { isOffline } = useOffline();
  const [cases, setCases] = useState<MaskedCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [fromCache, setFromCache] = useState(false);

  const loadWorklist = async () => {
    setLoading(true);
    setError(null);
    if (isOffline) {
      const cached = await getCachedWorklistCases();
      setCases(cached);
      setFromCache(true);
      setLoading(false);
      return;
    }

    try {
      const res = await apiFetch<{ cases: MaskedCase[] }>(
        `/api/cases?limit=60&sort=risk_desc${
          statusFilter !== 'ALL' ? `&status=${statusFilter}` : ''
        }${search.trim() ? `&search=${encodeURIComponent(search.trim())}` : ''}`
      );
      setCases(res.cases);
      setFromCache(false);
      if (statusFilter === 'ALL' && !search.trim()) {
        await cacheWorklistCases(res.cases);
      }
    } catch {
      const cached = await getCachedWorklistCases();
      if (cached.length > 0) {
        setCases(cached);
        setFromCache(true);
      } else {
        setError('Unable to load worklist and no cached offline cases found.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWorklist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, isOffline]);

  const filteredCases = cases.filter((c) => {
    if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.borrowerName.toLowerCase().includes(q) ||
      c.pincode.includes(q) ||
      c.accountLast4.includes(q)
    );
  });

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-[#0F2942] dark:text-white">
            Prioritised Worklist
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ranked by explainable risk score · {filteredCases.length} cases
            {fromCache ? ' (offline cache)' : ''}
          </p>
        </div>
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
          Synthetic
        </span>
      </div>

      {/* Search & Status filter */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Search borrower, pin code, last 4..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadWorklist()}
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2.5 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-sm font-medium"
        >
          <option value="ALL">All Statuses</option>
          <option value="OVERDUE">Overdue</option>
          <option value="PROMISED">Promised</option>
          <option value="PAYMENT_PENDING">Payment Pending</option>
          <option value="ESCALATED">Escalated</option>
          <option value="RESTRUCTURE">Restructure</option>
          <option value="DISPUTED">Disputed</option>
          <option value="PAID">Paid</option>
        </select>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadWorklist} />}

      {loading ? (
        <div className="space-y-3">
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
        </div>
      ) : filteredCases.length === 0 ? (
        <EmptyState
          title="No matching cases"
          description="Try clearing your search or status filter."
        />
      ) : (
        <div className="space-y-2.5">
          {filteredCases.map((c) => (
            <Link
              key={c.id}
              to={`/agent/cases/${c.id}`}
              className="block bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-3.5 hover:border-[#0D7A5F] transition active:scale-[0.99]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-[#0F2942] dark:text-white truncate">
                      {c.borrowerName}
                    </span>
                    <StatusBadge status={c.status} />
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                    <span className="font-mono">{c.accountNoMasked}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-0.5">
                      <MapPin className="w-3 h-3" />
                      {c.city} {c.pincode}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <RiskScorePill score={c.riskScore} />
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between text-xs border-t border-slate-100 dark:border-[#223247] pt-2">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Outstanding: </span>
                  <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatINR(c.outstandingAmount)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                    {c.dpd} DPD
                  </span>
                  <ChannelBadge channel={c.channel} />
                </div>
              </div>

              {c.riskReasons.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {c.riskReasons.slice(0, 3).map((r) => (
                    <span
                      key={r.code}
                      className={`text-[11px] px-2 py-0.5 rounded-md font-medium ${
                        r.delta >= 0
                          ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                          : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      }`}
                    >
                      {r.label}
                    </span>
                  ))}
                  {c.hardshipFlag && (
                    <span className="text-[11px] px-2 py-0.5 rounded-md font-medium bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300 inline-flex items-center gap-1">
                      <ShieldAlert className="w-3 h-3" /> Hardship
                    </span>
                  )}
                </div>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

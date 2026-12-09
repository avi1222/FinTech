import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  ChevronRight,
  MapPin,
  ShieldAlert,
  HeartHandshake,
  Clock,
  PauseCircle,
  CalendarCheck,
  Phone,
  FileText,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDateTime, formatINR } from '../../lib/format';
import { cacheWorklistCases, getCachedWorklistCases } from '../../lib/offlineQueue';
import { useOffline } from '../../context/OfflineContext';
import { ChannelBadge, RiskScorePill, StatusBadge } from '../../components/ui/Badge';
import { SkeletonCard } from '../../components/ui/Skeleton';
import { EmptyState, ErrorBanner } from '../../components/ui/EmptyState';
import type { MaskedCase } from '../../types';

type WorklistTab = 'PRIORITY' | 'CARE' | 'DISPUTE' | 'PENDING' | 'PROMISE';

function formatSlaCountdown(slaIso: string | null): string {
  if (!slaIso) return 'SLA 48h active';
  const diffMs = new Date(slaIso).getTime() - Date.now();
  if (diffMs <= 0) return 'SLA breached — escalate to L2';
  const hours = Math.floor(diffMs / 3600_000);
  const mins = Math.floor((diffMs % 3600_000) / 60_000);
  return `${hours}h ${mins}m left in SLA`;
}

export function AgentWorklistPage() {
  const { isOffline } = useOffline();
  const [cases, setCases] = useState<MaskedCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<WorklistTab>('PRIORITY');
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
        `/api/cases?limit=100&sort=priority_desc${
          search.trim() ? `&search=${encodeURIComponent(search.trim())}` : ''
        }`
      );
      setCases(res.cases);
      setFromCache(false);
      if (!search.trim()) {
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
  }, [isOffline]);

  const searched = cases.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.borrowerName.toLowerCase().includes(q) ||
      c.pincode.includes(q) ||
      c.accountLast4.includes(q) ||
      c.id.toLowerCase().includes(q)
    );
  });

  // Strict worklist separation rules:
  const onHoldDispute = searched.filter((c) => c.status === 'DISPUTED');
  const careQueue = searched.filter(
    (c) =>
      c.status !== 'DISPUTED' &&
      c.status !== 'PAID' &&
      c.status !== 'PAYMENT_PENDING' &&
      (c.hardshipFlag || c.status === 'RESTRUCTURE' || c.channel === 'ASSISTED_RESTRUCTURE')
  );
  const awaitingConfirmation = searched.filter((c) => c.status === 'PAYMENT_PENDING');
  const promiseTracker = searched.filter(
    (c) =>
      c.status === 'PROMISED' &&
      !c.hardshipFlag &&
      c.channel !== 'ASSISTED_RESTRUCTURE'
  );
  const priorityQueue = searched
    .filter(
      (c) =>
        (c.status === 'OVERDUE' || c.status === 'ESCALATED') &&
        !c.hardshipFlag &&
        c.channel !== 'ASSISTED_RESTRUCTURE'
    )
    .sort((a, b) => b.priorityScore - a.priorityScore || b.riskScore - a.riskScore);

  const tabItems: Array<{ id: WorklistTab; label: string; count: number }> = [
    { id: 'PRIORITY', label: 'Priority Queue', count: priorityQueue.length },
    { id: 'CARE', label: 'Care Queue', count: careQueue.length },
    { id: 'DISPUTE', label: 'On hold (dispute)', count: onHoldDispute.length },
    { id: 'PENDING', label: 'Awaiting confirmation', count: awaitingConfirmation.length },
    { id: 'PROMISE', label: 'Promise tracker', count: promiseTracker.length },
  ];

  const currentList =
    activeTab === 'PRIORITY'
      ? priorityQueue
      : activeTab === 'CARE'
        ? careQueue
        : activeTab === 'DISPUTE'
          ? onHoldDispute
          : activeTab === 'PENDING'
            ? awaitingConfirmation
            : promiseTracker;

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-[#0F2942] dark:text-white">
            Prioritised Worklist
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ranked by Priority (Risk × Value × Contact × Policy)
            {fromCache ? ' · offline cache' : ''}
          </p>
        </div>
        <Link
          to="/agent/route"
          className="px-2.5 py-1.5 rounded-lg bg-[#0D7A5F] text-white text-xs font-semibold shrink-0"
        >
          Plan my day
        </Link>
      </div>

      {/* Search */}
      <div className="relative">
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

      {/* Queue Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {tabItems.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition ${
              activeTab === t.id
                ? 'bg-[#0F2942] text-white border-[#0F2942]'
                : 'bg-white dark:bg-[#111C2B] border-slate-200 dark:border-[#223247] text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label} ({t.count})
          </button>
        ))}
      </div>

      {activeTab === 'CARE' && (
        <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 text-xs text-teal-900 dark:text-teal-200 flex items-start gap-2">
          <HeartHandshake className="w-4 h-4 shrink-0 mt-0.5 text-teal-700" />
          <span>
            <strong>Care Queue (Soft-Touch Only):</strong> Hardship &amp; Assisted cases are excluded from field chase ranking. Offer support calls, restructure plans, or extensions.
          </span>
        </div>
      )}

      {activeTab === 'DISPUTE' && (
        <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 text-xs text-purple-900 dark:text-purple-200 flex items-start gap-2">
          <PauseCircle className="w-4 h-4 shrink-0 mt-0.5 text-purple-700" />
          <span>
            <strong>On hold (dispute):</strong> Removed from priority ranking by DISPUTE_HOLD compliance rule until L2 Manager resolves within SLA.
          </span>
        </div>
      )}

      {error && <ErrorBanner message={error} onRetry={loadWorklist} />}

      {loading ? (
        <div className="space-y-3">
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
        </div>
      ) : currentList.length === 0 ? (
        <EmptyState
          title="No cases in this section"
          description="Try another queue tab or clear your search filter."
        />
      ) : (
        <div className="space-y-2.5">
          {currentList.map((c, idx) => (
            <div
              key={c.id}
              className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-3.5 hover:border-[#0D7A5F] transition"
            >
              <Link to={`/agent/cases/${c.id}`} className="block">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      {activeTab === 'PRIORITY' && (
                        <span className="text-[11px] font-extrabold text-[#0D7A5F] tabular-nums">
                          #{idx + 1} · P{Math.round(c.priorityScore)}
                        </span>
                      )}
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
                    <span className="text-slate-500 dark:text-slate-400">Overdue now: </span>
                    <span className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatINR(c.overdueAmount)}
                    </span>
                    <span className="text-[10px] text-slate-400 ml-1.5">
                      (Total {formatINR(c.outstandingAmount)})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                      {c.dpd} DPD
                    </span>
                    <ChannelBadge channel={c.channel} />
                  </div>
                </div>

                {activeTab === 'DISPUTE' && (
                  <div className="mt-2 p-2 rounded-lg bg-purple-50 dark:bg-purple-950/30 text-[11px] text-purple-900 dark:text-purple-200 flex items-center justify-between gap-2">
                    <span>Hold: {c.disputeReason || 'Compliance DISPUTE_HOLD active'}</span>
                    <span className="font-bold inline-flex items-center gap-1 shrink-0">
                      <Clock className="w-3 h-3" /> {formatSlaCountdown(c.disputeSlaDueAt)}
                    </span>
                  </div>
                )}

                {activeTab === 'PENDING' && (
                  <div className="mt-2 p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/30 text-[11px] text-indigo-900 dark:text-indigo-200 flex items-center justify-between">
                    <span>Awaiting signed gateway webhook confirmation</span>
                    <span className="font-mono">{formatDateTime(c.updatedAt)}</span>
                  </div>
                )}

                {activeTab === 'PROMISE' && (
                  <div className="mt-2 p-2 rounded-lg bg-blue-50 dark:bg-blue-950/30 text-[11px] text-blue-900 dark:text-blue-200 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1">
                      <CalendarCheck className="w-3.5 h-3.5" /> Active Promise Tracker
                    </span>
                    <span>{c.nextBestAction?.timing || 'Due date tracked'}</span>
                  </div>
                )}

                {c.riskReasons.length > 0 && activeTab !== 'DISPUTE' && (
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

              {activeTab === 'CARE' && (
                <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-[#223247] flex flex-wrap gap-1.5">
                  <Link
                    to={`/agent/cases/${c.id}`}
                    className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-900 text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <Phone className="w-3 h-3" /> Support Call
                  </Link>
                  <Link
                    to={`/agent/cases/${c.id}`}
                    className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-900 text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <FileText className="w-3 h-3" /> Restructure Offer
                  </Link>
                  <Link
                    to={`/agent/cases/${c.id}`}
                    className="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-900 text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <CalendarCheck className="w-3 h-3" /> Extension Request
                  </Link>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

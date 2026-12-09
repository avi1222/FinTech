import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Eye,
  Phone,
  MapPin,
  CreditCard,
  CalendarClock,
  AlertTriangle,
  MessageSquarePlus,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  FileSearch,
  Download,
  Sparkles,
} from 'lucide-react';
import { apiFetch, ApiError, getStoredToken } from '../../lib/api';
import { formatDateTime, formatINR, LANGUAGE_LABELS } from '../../lib/format';
import { cacheCaseDetail, getCachedCaseDetail } from '../../lib/offlineQueue';
import { useAuth } from '../../context/AuthContext';
import { useOffline } from '../../context/OfflineContext';
import { ChannelBadge, RiskScorePill, StatusBadge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { SkeletonCard } from '../../components/ui/Skeleton';
import { ErrorBanner } from '../../components/ui/EmptyState';
import { BorrowerNoteCapture } from '../../components/BorrowerNoteCapture';
import type { MaskedCase } from '../../types';

interface CaseDetailResponse {
  case: MaskedCase;
  notes: Array<{
    id: string;
    verbatim_text: string;
    language: string;
    reason_category: string;
    promised_date: string | null;
    sentiment: number;
    hardship_flag: number;
    confidence: number;
    created_at: string;
  }>;
  promises: Array<{
    id: string;
    promised_amount: number;
    promised_date: string;
    status: string;
    proposed_next_action: string | null;
    created_at: string;
  }>;
  payments: Array<{
    id: string;
    amount: number;
    channel: string;
    status: string;
    payment_token: string;
    receipt_no: string | null;
    utr: string | null;
    created_at: string;
  }>;
  visits: Array<{
    id: string;
    distance_meters: number;
    flagged_distance: number;
    outcome: string;
    remarks: string;
    created_at: string;
  }>;
  timeline: Array<{
    id: string;
    event_type: string;
    actor_name: string | null;
    summary: string;
    created_at: string;
  }>;
}

export function AgentCaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { isOffline, queueAction } = useOffline();

  const [nbaOverrideModal, setNbaOverrideModal] = useState(false);
  const [nbaChosenAction, setNbaChosenAction] = useState('Assign priority field visit');
  const [nbaOverrideReason, setNbaOverrideReason] = useState('');

  const [detail, setDetail] = useState<CaseDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'OVERVIEW' | 'TRAIL'>('OVERVIEW');
  const [caseAudit, setCaseAudit] = useState<{
    entries: Array<{
      id: string;
      seq_no: number;
      created_at: string;
      actor_id: string;
      actor_name: string | null;
      actor_role: string;
      action: string;
      entity_type: string;
      entity_id: string;
      after_json: string | null;
      entry_hash: string;
    }>;
    verification: { valid: boolean; totalChecked: number; durationMs: number; firstTamperedSeq: number | null };
  } | null>(null);

  // Unmask PII state
  const [unmasked, setUnmasked] = useState<{
    accountNo: string;
    phone: string;
    address: string;
  } | null>(null);
  const [unmaskModal, setUnmaskModal] = useState(false);

  // Action Modals
  const [callModal, setCallModal] = useState(false);
  const [callOutcome, setCallOutcome] = useState('CONNECTED');
  const [callNotes, setCallNotes] = useState('');

  const [visitModal, setVisitModal] = useState(false);
  const [visitLat, setVisitLat] = useState('');
  const [visitLng, setVisitLng] = useState('');
  const [visitOutcome, setVisitOutcome] = useState('MET_BORROWER');
  const [visitRemarks, setVisitRemarks] = useState('');
  const [gpsStatus, setGpsStatus] = useState('');

  const [ptpModal, setPtpModal] = useState(false);
  const [ptpAmount, setPtpAmount] = useState('');
  const [ptpDate, setPtpDate] = useState(() => {
    const d = new Date(Date.now() + 3 * 86400_000);
    return d.toISOString().slice(0, 10);
  });

  const [payModal, setPayModal] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payChannel, setPayChannel] = useState<'AGENT_SPOT' | 'DIGITAL_UPI'>('AGENT_SPOT');
  const [checkoutToken, setCheckoutToken] = useState<string | null>(null);

  const [disputeModal, setDisputeModal] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');

  const loadDetail = async () => {
    if (!id) return;
    setLoading(true);
    setError(null);

    if (isOffline) {
      const cached = (await getCachedCaseDetail(id)) as CaseDetailResponse | null;
      if (cached) {
        setDetail(cached);
        setPtpAmount(String(cached.case.emiAmount));
        setPayAmount(String(cached.case.emiAmount));
      } else {
        setError('Case not yet cached for offline viewing.');
      }
      setLoading(false);
      return;
    }

    try {
      const res = await apiFetch<CaseDetailResponse>(`/api/cases/${id}`);
      setDetail(res);
      setPtpAmount(String(res.case.overdueAmount || res.case.emiAmount));
      setPayAmount(String(res.case.overdueAmount || res.case.emiAmount));
      await cacheCaseDetail(id, res);
      apiFetch<typeof caseAudit>(`/api/cases/${id}/audit`)
        .then(setCaseAudit)
        .catch(() => undefined);
    } catch (err) {
      const cached = (await getCachedCaseDetail(id)) as CaseDetailResponse | null;
      if (cached) {
        setDetail(cached);
      } else {
        setError((err as Error).message);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isOffline]);

  const handleDownloadDossier = async () => {
    if (!id) return;
    const token = getStoredToken();
    const res = await fetch(`/api/cases/${id}/dossier.pdf`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      setBanner({ type: 'err', text: 'Unable to generate PDF dossier.' });
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RecoverIQ_Dossier_${id}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleNbaDecision = async (decision: 'ACCEPTED' | 'OVERRIDDEN') => {
    if (!id || !detail) return;
    const chosen =
      decision === 'ACCEPTED'
        ? detail.case.nextBestAction?.action || 'Accepted NBA'
        : nbaChosenAction;
    await apiFetch(`/api/cases/${id}/nba-decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        chosenAction: chosen,
        reason: decision === 'ACCEPTED' ? 'Manager accepted NBA recommendation' : nbaOverrideReason,
      }),
    });
    setNbaOverrideModal(false);
    setNbaOverrideReason('');
    setBanner({
      type: 'ok',
      text: `Next-Best-Action ${decision.toLowerCase()} & logged to Learning Loop + audit trail.`,
    });
    await loadDetail();
  };

  const handleRevealPii = async () => {
    if (!id) return;
    try {
      const res = await apiFetch<{ accountNo: string; phone: string; address: string }>(
        `/api/cases/${id}/unmask`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: 'Agent field verification' }),
        }
      );
      setUnmasked(res);
      setUnmaskModal(false);
      setBanner({ type: 'ok', text: 'PII unmasked and logged to tamper-evident audit trail.' });
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
    }
  };

  const handleLogCall = async () => {
    if (!detail) return;
    const c = detail.case;
    const payload = { outcome: callOutcome, notes: callNotes, durationSec: 65 };
    if (isOffline) {
      await queueAction({
        caseId: c.id,
        borrowerName: c.borrowerName,
        actionType: 'CALL_LOG',
        payload,
      });
      setCallModal(false);
      setCallNotes('');
      setBanner({ type: 'ok', text: 'Offline: Call log queued safely in IndexedDB.' });
      return;
    }

    try {
      await apiFetch(`/api/cases/${c.id}/calls`, {
        method: 'POST',
        idempotencyKey: `call-${crypto.randomUUID()}`,
        body: JSON.stringify(payload),
      });
      setCallModal(false);
      setCallNotes('');
      setBanner({ type: 'ok', text: 'Call logged (compliance verified).' });
      await loadDetail();
    } catch (err) {
      const apiErr = err as ApiError;
      setBanner({ type: 'err', text: apiErr.message });
      setCallModal(false);
    }
  };

  const captureBrowserGps = (simulateFar = false) => {
    if (!detail) return;
    if (simulateFar) {
      // Simulate ~1.1km away to test >500m flagging
      setVisitLat(String((detail.case.lat + 0.01).toFixed(5)));
      setVisitLng(String((detail.case.lng + 0.005).toFixed(5)));
      setGpsStatus('Simulated GPS coordinates ~1.1 km away (>500m flag test)');
      return;
    }
    if (!navigator.geolocation) {
      setVisitLat(String(detail.case.lat));
      setVisitLng(String(detail.case.lng));
      setGpsStatus('Geolocation unavailable — populated borrower pin coordinates');
      return;
    }
    setGpsStatus('Fetching browser GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setVisitLat(pos.coords.latitude.toFixed(5));
        setVisitLng(pos.coords.longitude.toFixed(5));
        setGpsStatus(`GPS locked (±${Math.round(pos.coords.accuracy)}m accuracy)`);
      },
      () => {
        setVisitLat(String((detail.case.lat + 0.0005).toFixed(5)));
        setVisitLng(String((detail.case.lng + 0.0005).toFixed(5)));
        setGpsStatus('GPS permission denied — using local site fallback coordinates');
      },
      { timeout: 4000 }
    );
  };

  const handleVisitCheckin = async () => {
    if (!detail) return;
    const c = detail.case;
    const lat = Number(visitLat || c.lat);
    const lng = Number(visitLng || c.lng);
    const payload = { lat, lng, outcome: visitOutcome, remarks: visitRemarks };

    if (isOffline) {
      await queueAction({
        caseId: c.id,
        borrowerName: c.borrowerName,
        actionType: 'VISIT_CHECKIN',
        payload,
      });
      setVisitModal(false);
      setVisitRemarks('');
      setBanner({ type: 'ok', text: 'Offline: GPS Visit Check-in queued in IndexedDB.' });
      return;
    }

    try {
      const res = await apiFetch<{
        visit: { distance_meters: number; flagged_distance: number };
      }>(`/api/cases/${c.id}/visits`, {
        method: 'POST',
        idempotencyKey: `visit-${crypto.randomUUID()}`,
        body: JSON.stringify(payload),
      });
      setVisitModal(false);
      setVisitRemarks('');
      setBanner({
        type: res.visit.flagged_distance ? 'err' : 'ok',
        text: `Check-in recorded (${res.visit.distance_meters}m from borrower address${
          res.visit.flagged_distance ? ' — FLAGGED >500m' : ''
        }).`,
      });
      await loadDetail();
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
      setVisitModal(false);
    }
  };

  const handleCreatePromise = async () => {
    if (!detail) return;
    const c = detail.case;
    const payload = { promisedAmount: Number(ptpAmount), promisedDate: ptpDate };
    if (isOffline) {
      await queueAction({
        caseId: c.id,
        borrowerName: c.borrowerName,
        actionType: 'PROMISE',
        payload,
      });
      setPtpModal(false);
      setBanner({ type: 'ok', text: 'Offline: Promise-to-Pay queued in IndexedDB.' });
      return;
    }

    try {
      await apiFetch(`/api/cases/${c.id}/promises`, {
        method: 'POST',
        idempotencyKey: `ptp-${crypto.randomUUID()}`,
        body: JSON.stringify(payload),
      });
      setPtpModal(false);
      setBanner({ type: 'ok', text: `Promise to pay ${formatINR(Number(ptpAmount))} recorded.` });
      await loadDetail();
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
    }
  };

  const handleInitiatePayment = async () => {
    if (!detail) return;
    try {
      const res = await apiFetch<{
        attempt: { payment_token: string; gateway_order_id: string };
      }>(`/api/cases/${detail.case.id}/payments/initiate`, {
        method: 'POST',
        idempotencyKey: `pay-${crypto.randomUUID()}`,
        body: JSON.stringify({ amount: Number(payAmount), channel: payChannel }),
      });
      setCheckoutToken(res.attempt.payment_token);
      setBanner({
        type: 'ok',
        text: 'Payment initiated -> Status is PAYMENT_PENDING until verified gateway webhook arrives.',
      });
      await loadDetail();
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
    }
  };

  const handleRaiseDispute = async () => {
    if (!detail) return;
    const payload = { reason: disputeReason };
    if (isOffline) {
      await queueAction({
        caseId: detail.case.id,
        borrowerName: detail.case.borrowerName,
        actionType: 'DISPUTE',
        payload,
      });
      setDisputeModal(false);
      setBanner({ type: 'ok', text: 'Offline: Dispute queued in IndexedDB.' });
      return;
    }

    try {
      await apiFetch(`/api/cases/${detail.case.id}/disputes`, {
        method: 'POST',
        idempotencyKey: `disp-${crypto.randomUUID()}`,
        body: JSON.stringify(payload),
      });
      setDisputeModal(false);
      setDisputeReason('');
      setBanner({
        type: 'ok',
        text: 'Dispute raised — Case placed on DISPUTE_HOLD with 48h manager SLA.',
      });
      await loadDetail();
    } catch (err) {
      setBanner({ type: 'err', text: (err as Error).message });
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <SkeletonCard lines={4} />
        <SkeletonCard lines={3} />
      </div>
    );
  }

  if (error || !detail) {
    return <ErrorBanner message={error || 'Case not found'} onRetry={loadDetail} />;
  }

  const c = detail.case;
  const sentimentText =
    c.latestSentiment !== null && c.latestSentiment !== undefined
      ? c.latestSentiment > 0.2
        ? 'Positive'
        : c.latestSentiment < -0.2
          ? 'Negative'
          : 'Neutral'
      : null;

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={user?.role === 'AGENT' ? '/agent' : '/cases'}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300"
        >
          <ArrowLeft className="w-4 h-4" /> Back to {user?.role === 'AGENT' ? 'Worklist' : 'Cases'}
        </Link>
        <div className="flex items-center gap-2 flex-wrap">
          {!isOffline && (
            <button
              onClick={handleDownloadDossier}
              className="px-3 py-1.5 rounded-xl bg-[#0F2942] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Download Dossier PDF
            </button>
          )}
          <div className="flex gap-1.5 bg-white dark:bg-[#111C2B] p-1 rounded-xl border border-slate-200 dark:border-[#223247] text-xs font-semibold">
            <button
              onClick={() => setActiveTab('OVERVIEW')}
              className={`px-3 py-1 rounded-lg ${
                activeTab === 'OVERVIEW' ? 'bg-[#0F2942] text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Overview
            </button>
            <button
              onClick={() => setActiveTab('TRAIL')}
              className={`px-3 py-1 rounded-lg inline-flex items-center gap-1 ${
                activeTab === 'TRAIL' ? 'bg-[#0F2942] text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <FileSearch className="w-3.5 h-3.5" /> Trail ({caseAudit?.entries.length ?? detail.timeline.length})
            </button>
          </div>
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-xl text-xs font-medium flex items-start gap-2 border ${
            banner.type === 'ok'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800'
              : 'bg-red-50 text-red-900 border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-800'
          }`}
        >
          {banner.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Case Summary Card */}
      <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg font-bold text-[#0F2942] dark:text-white">{c.borrowerName}</h1>
              <StatusBadge status={c.status} />
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {c.loanType === 'PERSONAL_LOAN' ? 'Personal Loan' : 'Two-Wheeler Loan'} ·{' '}
              {LANGUAGE_LABELS[c.language] || c.language}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="px-2 py-1 rounded-lg bg-[#0F2942] text-white text-[11px] font-bold tabular-nums">
              Priority {Math.round(c.priorityScore)}
            </span>
            <RiskScorePill score={c.riskScore} />
          </div>
        </div>

        {sentimentText && (
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0B131E] border border-slate-200 dark:border-[#223247] text-xs">
            <span className="text-slate-500">Borrower Sentiment</span>
            <div className="flex items-center gap-2">
              <span
                className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                  sentimentText === 'Positive'
                    ? 'bg-emerald-100 text-emerald-800'
                    : sentimentText === 'Negative'
                      ? 'bg-red-100 text-red-800'
                      : 'bg-amber-100 text-amber-800'
                }`}
              >
                {sentimentText}
              </span>
              <span className="font-mono font-semibold tabular-nums">
                ({c.latestSentiment?.toFixed(2)})
              </span>
            </div>
          </div>
        )}

        {/* Masked / Unmasked PII block */}
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E] border border-slate-200 dark:border-[#223247] space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Account</span>
            <span className="font-mono font-semibold">
              {unmasked ? unmasked.accountNo : c.accountNoMasked}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500">Mobile</span>
            <span className="font-mono font-semibold">
              {unmasked ? unmasked.phone : c.phoneMasked}
            </span>
          </div>
          <div className="flex items-start justify-between gap-3">
            <span className="text-slate-500 shrink-0">Address</span>
            <span className="text-right font-medium">
              {unmasked ? unmasked.address : c.addressMasked}
            </span>
          </div>
          {!unmasked && !isOffline && (
            <button
              onClick={() => setUnmaskModal(true)}
              className="mt-1.5 w-full py-1.5 rounded-lg border border-slate-300 dark:border-[#223247] text-xs font-semibold text-[#0F2942] dark:text-slate-200 flex items-center justify-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" /> Reveal Masked PII (Audit Logged)
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
            <div className="text-[11px] text-slate-500">Overdue now</div>
            <div className="text-sm font-bold tabular-nums text-[#0F2942] dark:text-white">
              {formatINR(c.overdueAmount)}
            </div>
            <div className="text-[10px] text-slate-400 tabular-nums">
              Total: {formatINR(c.outstandingAmount)}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
            <div className="text-[11px] text-slate-500">EMI</div>
            <div className="text-sm font-bold tabular-nums">{formatINR(c.emiAmount)}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B131E]">
            <div className="text-[11px] text-slate-500">DPD</div>
            <div className="text-sm font-bold tabular-nums">
              {c.dpd}d ({c.dpdBucket})
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
          <ChannelBadge channel={c.channel} />
          <span className="text-[11px] text-slate-500 dark:text-slate-400">{c.channelReason}</span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {c.riskReasons.map((r) => (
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
        </div>
      </div>

      {/* Next-Best-Action Card */}
      {c.nextBestAction?.action && (
        <div className="bg-gradient-to-br from-[#0F2942] to-[#163B5C] text-white rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
              <Sparkles className="w-4 h-4" /> Next-Best-Action Recommendation
            </span>
            <span className="px-2 py-0.5 rounded bg-white/15 text-[11px] font-semibold">
              {Math.round((c.nextBestAction.confidence || 0.8) * 100)}% conf · {c.nextBestAction.policyStatus}
            </span>
          </div>
          <div className="font-bold text-sm">{c.nextBestAction.action}</div>
          <div className="text-xs text-slate-200">Optimal timing: {c.nextBestAction.timing}</div>
          {c.nextBestAction.reasons?.length > 0 && (
            <ul className="text-[11px] text-slate-200 space-y-0.5 list-disc pl-4">
              {c.nextBestAction.reasons.slice(0, 3).map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
          {user && user.role !== 'AGENT' && !isOffline && (
            <div className="pt-2 flex gap-2 text-xs">
              <button
                onClick={() => handleNbaDecision('ACCEPTED')}
                className="px-3 py-1.5 rounded-lg bg-[#0D7A5F] hover:bg-[#149A79] font-semibold"
              >
                Accept NBA
              </button>
              <button
                onClick={() => setNbaOverrideModal(true)}
                className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 font-semibold"
              >
                Override with Reason
              </button>
            </div>
          )}
        </div>
      )}

      {/* Dedicated Case Audit Trail Tab */}
      {activeTab === 'TRAIL' ? (
        <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0F2942] dark:text-white">
              Cryptographic Audit Trail ({caseAudit?.entries.length ?? 0} entries)
            </h2>
            {caseAudit?.verification && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  caseAudit.verification.valid
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-red-100 text-red-800'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {caseAudit.verification.valid
                  ? `SHA-256 Hash-Verified (${caseAudit.verification.totalChecked.toLocaleString('en-IN')} chain rows)`
                  : `Chain Tamper at #${caseAudit.verification.firstTamperedSeq}`}
              </span>
            )}
          </div>
          {!caseAudit || caseAudit.entries.length === 0 ? (
            <p className="text-xs text-slate-500">No audit entries recorded for this case yet.</p>
          ) : (
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
              {caseAudit.entries.map((entry) => (
                <div
                  key={entry.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E] border border-slate-200 dark:border-[#223247] text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#0F2942] dark:text-emerald-300">
                      #{entry.seq_no} · {entry.action}
                    </span>
                    <span className="text-[11px] text-slate-500">{formatDateTime(entry.created_at)}</span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Actor: {entry.actor_name || entry.actor_id} ({entry.actor_role})
                  </div>
                  {entry.after_json && (
                    <div className="font-mono text-[10px] text-slate-500 break-all">
                      {entry.after_json}
                    </div>
                  )}
                  <div className="font-mono text-[10px] text-slate-400">
                    SHA-256: {entry.entry_hash.slice(0, 24)}…
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <>
      {/* Thumb-friendly Action Grid */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          onClick={() => setCallModal(true)}
          className="py-3 px-3 rounded-xl bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] font-semibold text-xs flex items-center justify-center gap-2 hover:border-[#0D7A5F]"
        >
          <Phone className="w-4 h-4 text-[#0D7A5F]" /> Log Call
        </button>
        <button
          onClick={() => {
            setVisitModal(true);
            captureBrowserGps(false);
          }}
          className="py-3 px-3 rounded-xl bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] font-semibold text-xs flex items-center justify-center gap-2 hover:border-[#0D7A5F]"
        >
          <MapPin className="w-4 h-4 text-blue-600" /> GPS Check-in
        </button>
        <button
          onClick={() => setPtpModal(true)}
          className="py-3 px-3 rounded-xl bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] font-semibold text-xs flex items-center justify-center gap-2 hover:border-[#0D7A5F]"
        >
          <CalendarClock className="w-4 h-4 text-amber-600" /> Promise-to-Pay
        </button>
        <button
          onClick={() => setPayModal(true)}
          disabled={isOffline}
          className="py-3 px-3 rounded-xl bg-[#0D7A5F] text-white font-semibold text-xs flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <CreditCard className="w-4 h-4" /> Collect / Link
        </button>
        <button
          onClick={() => setDisputeModal(true)}
          className="py-3 px-3 rounded-xl bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] font-semibold text-xs flex items-center justify-center gap-2 text-purple-700 dark:text-purple-300 col-span-2"
        >
          <AlertTriangle className="w-4 h-4" /> Raise Borrower Dispute (Freeze Outreach)
        </button>
      </div>

      {/* Borrower Note Capture link/section placeholder (wired in Phase 5) */}
      <div
        id="borrower-note-slot"
        className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-4"
      >
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-bold text-[#0F2942] dark:text-white flex items-center gap-1.5">
            <MessageSquarePlus className="w-4 h-4 text-[#0D7A5F]" />
            Borrower Notes ({detail.notes.length})
          </h2>
        </div>
        {detail.notes.length === 0 ? (
          <p className="text-xs text-slate-500">No verbatim borrower notes captured yet.</p>
        ) : (
          <div className="space-y-2">
            {detail.notes.map((n) => (
              <div
                key={n.id}
                className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#0B131E] border border-slate-200 dark:border-[#223247] text-xs"
              >
                <div className="italic text-slate-800 dark:text-slate-100">
                  “{n.verbatim_text}”
                </div>
                <div className="mt-1.5 flex items-center flex-wrap gap-1.5 text-[11px]">
                  <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-semibold">
                    {n.reason_category}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
                    Sentiment: {n.sentiment}
                  </span>
                  {n.hardship_flag === 1 && (
                    <span className="px-1.5 py-0.5 rounded bg-teal-100 text-teal-900 font-semibold">
                      Hardship
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        <BorrowerNoteCapture
          caseId={c.id}
          defaultLanguage={c.language}
          disabled={isOffline}
          onSaved={() => {
            setBanner({
              type: 'ok',
              text: 'Verbatim note saved, risk score recalculated, and city/state sentiment updated.',
            });
            loadDetail();
          }}
        />
      </div>

      {/* Timeline */}
      <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-4">
        <h2 className="text-sm font-bold text-[#0F2942] dark:text-white mb-3">
          Full Case Trail ({detail.timeline.length})
        </h2>
        {detail.timeline.length === 0 ? (
          <p className="text-xs text-slate-500">No events recorded yet.</p>
        ) : (
          <div className="space-y-3 border-l-2 border-slate-200 dark:border-[#223247] pl-3.5">
            {detail.timeline.map((evt) => (
              <div key={evt.id} className="text-xs">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {evt.summary}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {evt.event_type} · {evt.actor_name || 'System'} · {formatDateTime(evt.created_at)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
        </>
      )}

      {/* Modals */}
      <Modal open={unmaskModal} onClose={() => setUnmaskModal(false)} title="Confirm PII Unmask">
        <p className="text-xs text-slate-600 dark:text-slate-300 mb-4">
          Revealing full account number, phone number, and home address is recorded permanently in the tamper-evident audit trail.
        </p>
        <div className="flex justify-end gap-2">
          <button
            onClick={() => setUnmaskModal(false)}
            className="px-3 py-2 rounded-lg border text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            onClick={handleRevealPii}
            className="px-4 py-2 rounded-lg bg-[#0F2942] text-white text-xs font-semibold"
          >
            Confirm & Reveal
          </button>
        </div>
      </Modal>

      <Modal open={callModal} onClose={() => setCallModal(false)} title="Log Borrower Call">
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">Call Outcome</label>
            <select
              value={callOutcome}
              onChange={(e) => setCallOutcome(e.target.value)}
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            >
              <option value="CONNECTED">Connected</option>
              <option value="PROMISE_GIVEN">Promise Given</option>
              <option value="CALLBACK_REQUESTED">Callback Requested</option>
              <option value="NO_ANSWER">No Answer</option>
              <option value="SWITCHED_OFF">Switched Off</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Remarks</label>
            <textarea
              rows={3}
              value={callNotes}
              onChange={(e) => setCallNotes(e.target.value)}
              placeholder="Summary of conversation..."
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            />
          </div>
          <button
            onClick={handleLogCall}
            className="w-full py-2.5 rounded-xl bg-[#0D7A5F] text-white font-semibold"
          >
            {isOffline ? 'Queue Call Offline' : 'Save Call Log'}
          </button>
        </div>
      </Modal>

      <Modal open={visitModal} onClose={() => setVisitModal(false)} title="GPS Visit Check-in">
        <div className="space-y-3 text-xs">
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B131E] border dark:border-[#223247]">
            <div className="font-semibold">GPS Status</div>
            <div className="text-slate-500 mt-0.5">{gpsStatus}</div>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => captureBrowserGps(false)}
                className="px-2.5 py-1 rounded bg-slate-200 dark:bg-slate-800 font-semibold"
              >
                Use Real GPS
              </button>
              <button
                type="button"
                onClick={() => captureBrowserGps(true)}
                className="px-2.5 py-1 rounded bg-amber-100 text-amber-900 font-semibold"
              >
                Simulate &gt;500m Away
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold mb-1">Latitude</label>
              <input
                value={visitLat}
                onChange={(e) => setVisitLat(e.target.value)}
                className="w-full p-2 rounded-lg border dark:bg-[#0B131E] dark:border-[#223247] font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Longitude</label>
              <input
                value={visitLng}
                onChange={(e) => setVisitLng(e.target.value)}
                className="w-full p-2 rounded-lg border dark:bg-[#0B131E] dark:border-[#223247] font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">Visit Outcome</label>
            <select
              value={visitOutcome}
              onChange={(e) => setVisitOutcome(e.target.value)}
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            >
              <option value="MET_BORROWER">Met Borrower</option>
              <option value="COLLECTED">Collected Payment</option>
              <option value="DOOR_LOCKED">Door Locked</option>
              <option value="NEIGHBOUR_INFO">Spoke with Neighbour</option>
              <option value="SHIFTED">Borrower Shifted</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Remarks</label>
            <textarea
              rows={2}
              value={visitRemarks}
              onChange={(e) => setVisitRemarks(e.target.value)}
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            />
          </div>
          <button
            onClick={handleVisitCheckin}
            className="w-full py-2.5 rounded-xl bg-[#0F2942] text-white font-semibold"
          >
            {isOffline ? 'Queue Check-in Offline' : 'Submit GPS Check-in'}
          </button>
        </div>
      </Modal>

      <Modal open={ptpModal} onClose={() => setPtpModal(false)} title="Create Promise-to-Pay">
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">Promised Amount (INR)</label>
            <input
              type="number"
              value={ptpAmount}
              onChange={(e) => setPtpAmount(e.target.value)}
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Promised Date</label>
            <input
              type="date"
              value={ptpDate}
              onChange={(e) => setPtpDate(e.target.value)}
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            />
          </div>
          <button
            onClick={handleCreatePromise}
            className="w-full py-2.5 rounded-xl bg-[#0D7A5F] text-white font-semibold"
          >
            {isOffline ? 'Queue Promise Offline' : 'Record Promise'}
          </button>
        </div>
      </Modal>

      <Modal open={payModal} onClose={() => setPayModal(false)} title="Record Spot / Link Payment">
        <div className="space-y-3 text-xs">
          <p className="text-slate-500">
            Creates a <strong>PAYMENT_PENDING</strong> order. The case only moves to <strong>PAID</strong> once the signed gateway webhook confirms settlement.
          </p>
          <div>
            <label className="block font-semibold mb-1">Amount (INR)</label>
            <input
              type="number"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Collection Mode</label>
            <select
              value={payChannel}
              onChange={(e) => setPayChannel(e.target.value as 'AGENT_SPOT' | 'DIGITAL_UPI')}
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            >
              <option value="AGENT_SPOT">Collected on Spot (QR / UPI Intent)</option>
              <option value="DIGITAL_UPI">Digital Payment Link</option>
            </select>
          </div>
          <button
            onClick={handleInitiatePayment}
            className="w-full py-2.5 rounded-xl bg-[#0D7A5F] text-white font-semibold"
          >
            Create Payment Order
          </button>
          {checkoutToken && (
            <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 space-y-2">
              <div className="font-semibold text-indigo-900 dark:text-indigo-200">
                Checkout Link Ready (Order Pending)
              </div>
              <Link
                to={`/pay/${checkoutToken}`}
                className="inline-block px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold"
              >
                Open Mock Gateway Checkout →
              </Link>
            </div>
          )}
        </div>
      </Modal>

      <Modal open={disputeModal} onClose={() => setDisputeModal(false)} title="Raise Borrower Dispute">
        <div className="space-y-3 text-xs">
          <p className="text-slate-500">
            Raising a dispute immediately activates <strong>DISPUTE_HOLD</strong> (blocking all automated nudges and calls) and assigns the L2 Manager with a 48h SLA.
          </p>
          <textarea
            rows={3}
            value={disputeReason}
            onChange={(e) => setDisputeReason(e.target.value)}
            placeholder="Describe borrower's dispute (e.g., already paid EMI, excess late fee)..."
            className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
          />
          <button
            onClick={handleRaiseDispute}
            disabled={disputeReason.trim().length < 5}
            className="w-full py-2.5 rounded-xl bg-purple-700 text-white font-semibold disabled:opacity-50"
          >
            Confirm Dispute Hold
          </button>
        </div>
      </Modal>

      <Modal open={nbaOverrideModal} onClose={() => setNbaOverrideModal(false)} title="Override Next-Best-Action">
        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">Chosen Action</label>
            <input
              value={nbaChosenAction}
              onChange={(e) => setNbaChosenAction(e.target.value)}
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Override Reason (feeds Learning Loop)</label>
            <textarea
              rows={3}
              value={nbaOverrideReason}
              onChange={(e) => setNbaOverrideReason(e.target.value)}
              placeholder="Explain why manager is overriding the recommended action..."
              className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
            />
          </div>
          <button
            disabled={nbaOverrideReason.trim().length < 3}
            onClick={() => handleNbaDecision('OVERRIDDEN')}
            className="w-full py-2.5 rounded-xl bg-[#0F2942] text-white font-semibold disabled:opacity-50"
          >
            Record NBA Override (Audit Logged)
          </button>
        </div>
      </Modal>
    </div>
  );
}

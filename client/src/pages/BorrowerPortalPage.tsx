import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  CreditCard,
  Lock,
  ShieldCheck,
  Smartphone,
  XCircle,
  CalendarClock,
  HeartHandshake,
  AlertTriangle,
  Globe,
} from 'lucide-react';
import { formatINR } from '../lib/format';

type LangCode = 'en' | 'hi' | 'mr' | 'kn' | 'gu' | 'ta';

const PORTAL_COPY: Record<
  LangCode,
  {
    title: string;
    overdueNow: string;
    totalOutstanding: string;
    payNow: string;
    promiseDate: string;
    cantPay: string;
    disputeThis: string;
    helpline: string;
  }
> = {
  en: {
    title: 'Borrower Self-Service Portal',
    overdueNow: 'Overdue now',
    totalOutstanding: 'Total outstanding',
    payNow: 'Pay Now (UPI / Card)',
    promiseDate: 'Promise a Date',
    cantPay: "I can't pay right now",
    disputeThis: 'Dispute This',
    helpline: 'Care Helpline',
  },
  hi: {
    title: 'ग्राहक स्व-सेवा पोर्टल',
    overdueNow: 'अभी बकाया (Overdue now)',
    totalOutstanding: 'कुल बकाया',
    payNow: 'अभी भुगतान करें (UPI / कार्ड)',
    promiseDate: 'भुगतान तारीख चुनें',
    cantPay: 'मैं अभी भुगतान नहीं कर सकता',
    disputeThis: 'बिल पर आपत्ति दर्ज करें',
    helpline: 'हेल्पलाइन',
  },
  mr: {
    title: 'कर्जदार स्व-सेवा पोर्टल',
    overdueNow: 'सध्या थकीत (Overdue now)',
    totalOutstanding: 'एकूण थकबाकी',
    payNow: 'आता पेमेंट करा (UPI / कार्ड)',
    promiseDate: 'पेमेंट तारीख निवडा',
    cantPay: 'मी सध्या भरू शकत नाही',
    disputeThis: 'तक्रार / विवाद नोंदवा',
    helpline: 'मदत केंद्र',
  },
  kn: {
    title: 'ಸಾಲಗಾರರ ಸ್ವಯಂ-ಸೇವಾ ಪೋರ್ಟಲ್',
    overdueNow: 'ಪ್ರಸ್ತುತ ಬಾಕಿ (Overdue now)',
    totalOutstanding: 'ಒಟ್ಟು ಬಾಕಿ',
    payNow: 'ಈಗ ಪಾವತಿಸಿ (UPI / ಕಾರ್ಡ್)',
    promiseDate: 'ದಿನಾಂಕವನ್ನು ತಿಳಿಸಿ',
    cantPay: 'ನನಗೆ ಈಗ ಪಾವತಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ',
    disputeThis: 'ವಿವಾದ ದಾಖಲಿಸಿ',
    helpline: 'ಸಹಾಯವಾಣಿ',
  },
  gu: {
    title: 'ગ્રાહક સ્વ-સેવા પોર્ટલ',
    overdueNow: 'હાલ બાકી (Overdue now)',
    totalOutstanding: 'કુલ બાકી',
    payNow: 'હમણાં ચૂકવો (UPI / કાર્ડ)',
    promiseDate: 'તારીખ પસંદ કરો',
    cantPay: 'હું હમણાં ચૂકવી શકતો નથી',
    disputeThis: 'તકરાર નોંધાવો',
    helpline: 'હેલ્પલાઇન',
  },
  ta: {
    title: 'வாடிக்கையாளர் சுய-சேவை தளம்',
    overdueNow: 'தற்போதைய நிலுவை (Overdue now)',
    totalOutstanding: 'மொத்த நிலுவை',
    payNow: 'இப்போது செலுத்துங்கள் (UPI / அட்டை)',
    promiseDate: 'தேதியை உறுதி செய்',
    cantPay: 'என்னால் இப்போது செலுத்த முடியவில்லை',
    disputeThis: 'புகார் பதிவு செய்',
    helpline: 'உதவி எண்',
  },
};

interface PortalData {
  shortCode: string | null;
  paymentToken: string;
  lenderName: string;
  helpline: string;
  summary: {
    caseId: string;
    borrowerName: string;
    accountNoMasked: string;
    city: string;
    state: string;
    loanType: string;
    emiAmount: number;
    overdueNow: number;
    totalOutstanding: number;
    dpd: number;
    status: string;
    language: LangCode;
    hardshipFlag: boolean;
    disputeReason: string | null;
    disputeSlaDueAt: string | null;
  };
  order: { gateway_order_id: string; amount: number; status: string; receipt_no?: string; utr?: string } | null;
  activePromise: { promised_amount: number; promised_date: string } | null;
  lastReceipt: { receipt_no: string; utr: string; amount: number } | null;
}

export function BorrowerPortalPage() {
  const { token, code } = useParams<{ token?: string; code?: string }>();
  const codeOrToken = code || token || '';

  const [data, setData] = useState<PortalData | null>(null);
  const [lang, setLang] = useState<LangCode>('en');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionTab, setActionTab] = useState<'PAY' | 'PROMISE' | 'HARDSHIP' | 'DISPUTE'>('PAY');

  const [payMethod, setPayMethod] = useState<'UPI' | 'CARD'>('UPI');
  const [upiId, setUpiId] = useState('borrower@okicici');
  const [promiseDate, setPromiseDate] = useState(() =>
    new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
  );
  const [hardshipReason, setHardshipReason] = useState('');
  const [disputeReason, setDisputeReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string; receiptNo?: string; utr?: string } | null>(null);

  const loadPortal = async () => {
    if (!codeOrToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(codeOrToken)}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Portal link unavailable');
      setData(body);
      if (body.summary?.language) setLang(body.summary.language);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPortal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeOrToken]);

  const handlePay = async (outcome: 'SUCCESS' | 'FAIL') => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(codeOrToken)}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome, amount: data?.summary.overdueNow }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Payment failed');
      setFeedback({
        ok: body.status !== 'FAILED',
        text:
          body.status === 'FAILED'
            ? 'Payment attempt declined by bank switch — your account status remains open for retry.'
            : `Payment confirmed via signed webhook! Receipt ${body.receiptNo} (UTR ${body.utr})`,
        receiptNo: body.receiptNo,
        utr: body.utr,
      });
      await loadPortal();
    } catch (e) {
      setFeedback({ ok: false, text: (e as Error).message });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePromise = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(codeOrToken)}/promise`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ promisedDate: promiseDate, promisedAmount: data?.summary.overdueNow }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not record promise');
      setFeedback({
        ok: true,
        text: `Promise recorded for ${promiseDate} (${formatINR(body.amount)}). Logged to case trail & audit chain.`,
      });
      await loadPortal();
    } catch (e) {
      setFeedback({ ok: false, text: (e as Error).message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleHardship = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(codeOrToken)}/hardship`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: hardshipReason, language: lang }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not submit hardship request');
      setFeedback({ ok: true, text: body.message });
      setHardshipReason('');
      await loadPortal();
    } catch (e) {
      setFeedback({ ok: false, text: (e as Error).message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDispute = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/portal/${encodeURIComponent(codeOrToken)}/dispute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: disputeReason }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not raise dispute');
      setFeedback({
        ok: true,
        text: `Dispute registered. Outbound reminders are paused automatically (SLA due ${String(body.disputeSlaDueAt).slice(0, 16)}).`,
      });
      setDisputeReason('');
      await loadPortal();
    } catch (e) {
      setFeedback({ ok: false, text: (e as Error).message });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0B131E] p-4">
        <div className="text-sm font-semibold text-slate-500">Loading your secure loan portal...</div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0B131E] p-4">
        <div className="max-w-md w-full bg-white dark:bg-[#111C2B] border rounded-2xl p-6 text-center space-y-3">
          <XCircle className="w-10 h-10 text-red-500 mx-auto" />
          <h1 className="text-base font-bold">Portal Link Unavailable</h1>
          <p className="text-xs text-slate-500">{error}</p>
          <Link to="/" className="inline-block text-xs font-semibold text-[#0D7A5F]">
            Return to RecoverIQ
          </Link>
        </div>
      </div>
    );
  }

  const t = PORTAL_COPY[lang];
  const s = data.summary;
  const isPaid = s.status === 'PAID';

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B131E] flex flex-col justify-between p-4 sm:p-6">
      <div className="max-w-lg w-full mx-auto bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl shadow-lg overflow-hidden">
        {/* Header */}
        <div className="bg-[#0F2942] text-white px-5 py-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] text-slate-300">{data.lenderName} · {t.title}</div>
              <div className="text-base font-bold">{s.borrowerName}</div>
              <div className="text-[11px] font-mono text-slate-300">
                A/C {s.accountNoMasked} · {s.city}, {s.state}
              </div>
            </div>
            <div className="flex items-center gap-1.5 bg-white/10 rounded-xl px-2 py-1">
              <Globe className="w-3.5 h-3.5 text-emerald-300" />
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value as LangCode)}
                aria-label="Language switcher"
                className="bg-transparent text-xs font-semibold focus:outline-none"
              >
                <option value="en" className="text-slate-900">English</option>
                <option value="hi" className="text-slate-900">हिन्दी</option>
                <option value="mr" className="text-slate-900">मराठी</option>
                <option value="kn" className="text-slate-900">ಕನ್ನಡ</option>
                <option value="gu" className="text-slate-900">ગુજરાતી</option>
                <option value="ta" className="text-slate-900">தமிழ்</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-white/10">
            <div className="p-2.5 rounded-xl bg-white/10">
              <div className="text-[11px] text-slate-300">{t.overdueNow}</div>
              <div className="text-xl font-extrabold tabular-nums">{formatINR(s.overdueNow)}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/10">
              <div className="text-[11px] text-slate-300">{t.totalOutstanding}</div>
              <div className="text-lg font-bold tabular-nums">{formatINR(s.totalOutstanding)}</div>
              <div className="text-[10px] text-slate-300">Status: {s.status}</div>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {feedback && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                feedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{feedback.text}</span>
            </div>
          )}

          {isPaid ? (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-[#0D7A5F] mx-auto" />
              <div className="font-bold text-base text-emerald-900 dark:text-emerald-200">
                Payment Confirmed &amp; Account Settled
              </div>
              {data.lastReceipt && (
                <div className="text-xs font-mono text-emerald-800 dark:text-emerald-300">
                  Receipt: {data.lastReceipt.receipt_no} · UTR: {data.lastReceipt.utr}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Self-Service Action Tabs */}
              <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
                <button
                  onClick={() => setActionTab('PAY')}
                  className={`p-2.5 rounded-xl border flex items-center justify-center gap-1.5 ${
                    actionTab === 'PAY' ? 'bg-[#0D7A5F] text-white border-[#0D7A5F]' : 'border-slate-200 dark:border-[#223247]'
                  }`}
                >
                  <CreditCard className="w-4 h-4" /> {t.payNow}
                </button>
                <button
                  onClick={() => setActionTab('PROMISE')}
                  className={`p-2.5 rounded-xl border flex items-center justify-center gap-1.5 ${
                    actionTab === 'PROMISE' ? 'bg-[#0F2942] text-white border-[#0F2942]' : 'border-slate-200 dark:border-[#223247]'
                  }`}
                >
                  <CalendarClock className="w-4 h-4" /> {t.promiseDate}
                </button>
                <button
                  onClick={() => setActionTab('HARDSHIP')}
                  className={`p-2.5 rounded-xl border flex items-center justify-center gap-1.5 ${
                    actionTab === 'HARDSHIP' ? 'bg-teal-700 text-white border-teal-700' : 'border-slate-200 dark:border-[#223247]'
                  }`}
                >
                  <HeartHandshake className="w-4 h-4" /> {t.cantPay}
                </button>
                <button
                  onClick={() => setActionTab('DISPUTE')}
                  className={`p-2.5 rounded-xl border flex items-center justify-center gap-1.5 ${
                    actionTab === 'DISPUTE' ? 'bg-purple-700 text-white border-purple-700' : 'border-slate-200 dark:border-[#223247]'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4" /> {t.disputeThis}
                </button>
              </div>

              {actionTab === 'PAY' && (
                <div className="space-y-3 text-xs border-t pt-3 dark:border-[#223247]">
                  <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-[#0B131E] rounded-xl font-semibold">
                    <button
                      onClick={() => setPayMethod('UPI')}
                      className={`py-2 rounded-lg flex items-center justify-center gap-1 ${
                        payMethod === 'UPI' ? 'bg-white dark:bg-[#111C2B] shadow-sm' : 'text-slate-500'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" /> UPI / QR
                    </button>
                    <button
                      onClick={() => setPayMethod('CARD')}
                      className={`py-2 rounded-lg flex items-center justify-center gap-1 ${
                        payMethod === 'CARD' ? 'bg-white dark:bg-[#111C2B] shadow-sm' : 'text-slate-500'
                      }`}
                    >
                      <CreditCard className="w-3.5 h-3.5" /> RuPay / Card
                    </button>
                  </div>
                  {payMethod === 'UPI' ? (
                    <input
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247] font-mono"
                    />
                  ) : (
                    <input
                      readOnly
                      value="4111 •••• •••• 1111 (Simulated Gateway)"
                      className="w-full p-2.5 rounded-xl border bg-slate-50 dark:bg-[#0B131E] dark:border-[#223247] font-mono"
                    />
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      disabled={submitting || s.status === 'DISPUTED'}
                      onClick={() => handlePay('SUCCESS')}
                      className="py-2.5 rounded-xl bg-[#0D7A5F] text-white font-bold disabled:opacity-50"
                    >
                      {submitting ? 'Processing...' : `Pay ${formatINR(s.overdueNow)}`}
                    </button>
                    <button
                      disabled={submitting || s.status === 'DISPUTED'}
                      onClick={() => handlePay('FAIL')}
                      className="py-2.5 rounded-xl border border-red-300 text-red-700 font-bold disabled:opacity-50"
                    >
                      Simulate Failure
                    </button>
                  </div>
                </div>
              )}

              {actionTab === 'PROMISE' && (
                <div className="space-y-3 text-xs border-t pt-3 dark:border-[#223247]">
                  <p className="text-slate-500">
                    Choose a payment date that fits your cash flow. We will hold field visits while your promise is active.
                  </p>
                  <input
                    type="date"
                    value={promiseDate}
                    onChange={(e) => setPromiseDate(e.target.value)}
                    className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
                  />
                  <button
                    disabled={submitting}
                    onClick={handlePromise}
                    className="w-full py-2.5 rounded-xl bg-[#0F2942] text-white font-bold disabled:opacity-50"
                  >
                    {submitting ? 'Saving...' : 'Confirm Payment Date'}
                  </button>
                </div>
              )}

              {actionTab === 'HARDSHIP' && (
                <div className="space-y-3 text-xs border-t pt-3 dark:border-[#223247]">
                  <p className="text-slate-500">
                    Facing job loss, medical emergency, or income disruption? Your account moves immediately to our soft-touch Care Desk.
                  </p>
                  <textarea
                    rows={3}
                    value={hardshipReason}
                    onChange={(e) => setHardshipReason(e.target.value)}
                    placeholder="Briefly share your situation (any language)..."
                    className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
                  />
                  <button
                    disabled={submitting || hardshipReason.trim().length < 3}
                    onClick={handleHardship}
                    className="w-full py-2.5 rounded-xl bg-teal-700 text-white font-bold disabled:opacity-50"
                  >
                    {submitting ? 'Submitting...' : 'Request Care Desk Support'}
                  </button>
                </div>
              )}

              {actionTab === 'DISPUTE' && (
                <div className="space-y-3 text-xs border-t pt-3 dark:border-[#223247]">
                  <p className="text-slate-500">
                    Already paid or charged an incorrect fee? Raising a dispute freezes all reminders until reviewed under our 48h SLA.
                  </p>
                  <textarea
                    rows={3}
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    placeholder="Describe the billing or payment discrepancy..."
                    className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
                  />
                  <button
                    disabled={submitting || disputeReason.trim().length < 5}
                    onClick={handleDispute}
                    className="w-full py-2.5 rounded-xl bg-purple-700 text-white font-bold disabled:opacity-50"
                  >
                    {submitting ? 'Registering...' : 'Submit Dispute & Pause Outreach'}
                  </button>
                </div>
              )}
            </>
          )}

          <div className="pt-3 border-t border-slate-100 dark:border-[#223247] flex items-center justify-between text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Lock className="w-3 h-3" /> HMAC-SHA256 Verified
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-[#0D7A5F]" /> {t.helpline}: {data.helpline}
            </span>
          </div>
        </div>
      </div>

      <footer className="text-center text-[11px] text-slate-500 pt-4">
        Synthetic data / simulated gateway and messaging · One case. One trail. Full visibility.
      </footer>
    </div>
  );
}

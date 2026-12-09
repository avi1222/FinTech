import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, CreditCard, Lock, ShieldCheck, Smartphone, XCircle } from 'lucide-react';
import { formatINR } from '../lib/format';

interface CheckoutInfo {
  order: {
    id: string;
    case_id: string;
    amount: number;
    channel: string;
    gateway_order_id: string;
    status: string;
    receipt_no: string | null;
    utr: string | null;
  };
  borrower: {
    borrowerName: string;
    accountLast4: string;
    city: string;
    state: string;
    overdueAmount?: number;
    outstandingAmount?: number;
    caseStatus: string;
  };
}

export function GatewayCheckoutPage() {
  const { token, code } = useParams<{ token?: string; code?: string }>();
  const [resolvedToken, setResolvedToken] = useState<string | undefined>(token);
  const [info, setInfo] = useState<CheckoutInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'UPI' | 'CARD'>('UPI');
  const [upiId, setUpiId] = useState('borrower@okicici');
  const [processing, setProcessing] = useState(false);
  const [result, setResult] = useState<{
    status: string;
    receiptNo?: string;
    utr?: string;
    webhookEventId?: string;
  } | null>(null);

  const loadOrder = async () => {
    setLoading(true);
    setError(null);
    try {
      let activeToken = token;
      if (!activeToken && code) {
        const res = await fetch(`/api/portal/resolve/${encodeURIComponent(code)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Short payment link not found');
        activeToken = data.payment_token;
        setResolvedToken(activeToken);
      }
      if (!activeToken) return;
      const r = await fetch(`/api/gateway/checkout/${encodeURIComponent(activeToken)}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Invalid payment link');
      setInfo(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, code]);

  const handleOutcome = async (outcome: 'SUCCESS' | 'FAIL') => {
    const activeToken = resolvedToken || token;
    if (!activeToken) return;
    setProcessing(true);
    setError(null);
    try {
      const res = await fetch(`/api/gateway/checkout/${encodeURIComponent(activeToken)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outcome }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Payment processing error');
      setResult(data);
      loadOrder();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setProcessing(false);
    }
  };

  if (loading && !info) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0B131E] p-4">
        <div className="text-sm font-semibold text-slate-500">Verifying signed payment link...</div>
      </div>
    );
  }

  if (error && !info) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0B131E] p-4">
        <div className="max-w-md w-full bg-white dark:bg-[#111C2B] border rounded-2xl p-6 text-center space-y-3">
          <XCircle className="w-10 h-10 text-red-500 mx-auto" />
          <h1 className="text-base font-bold">Checkout Link Unavailable</h1>
          <p className="text-xs text-slate-500">{error}</p>
          <Link to="/login" className="inline-block text-xs font-semibold text-[#0D7A5F]">
            Return to RecoverIQ
          </Link>
        </div>
      </div>
    );
  }

  const order = info!.order;
  const borrower = info!.borrower;
  const isCaptured = order.status === 'CAPTURED' || result?.status === 'PAID';

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B131E] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl shadow-lg overflow-hidden">
        {/* Header */}
        <div className="bg-[#0F2942] text-white px-5 py-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-300">RecoverIQ Secure Pay (Mock Razorpay)</div>
            <div className="text-base font-bold">{borrower.borrowerName}</div>
            <div className="text-[11px] font-mono text-slate-300">
              A/C XXXX-XXXX-{borrower.accountLast4} · {borrower.city}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-slate-300">Overdue now</div>
            <div className="text-xl font-extrabold tabular-nums">{formatINR(order.amount)}</div>
            {borrower.outstandingAmount !== undefined && (
              <div className="text-[10px] text-slate-300 tabular-nums">
                Total outstanding: {formatINR(borrower.outstandingAmount)}
              </div>
            )}
          </div>
        </div>

        <div className="p-5 space-y-4">
          {isCaptured ? (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2 text-center">
              <CheckCircle2 className="w-10 h-10 text-[#0D7A5F] mx-auto" />
              <h2 className="text-base font-bold text-emerald-900 dark:text-emerald-200">
                Payment Confirmed via Signed Webhook
              </h2>
              <p className="text-xs text-emerald-800 dark:text-emerald-300">
                Digital Receipt: <strong>{order.receipt_no || result?.receiptNo}</strong>
              </p>
              <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                UTR: {order.utr || result?.utr}
              </p>
              {result?.webhookEventId && (
                <p className="text-[11px] font-mono text-slate-500">
                  HMAC Event: {result.webhookEventId}
                </p>
              )}
              <div className="pt-2">
                <Link
                  to={-1 as unknown as string}
                  onClick={(e) => {
                    e.preventDefault();
                    window.history.back();
                  }}
                  className="inline-block px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-semibold"
                >
                  Return to Case
                </Link>
              </div>
            </div>
          ) : (
            <>
              {result?.status === 'FAILED' && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 text-xs text-red-700 dark:text-red-300">
                  Previous payment attempt failed — webhook notified RecoverIQ and reverted case from PAYMENT_PENDING.
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-[#0B131E] rounded-xl text-xs font-semibold">
                <button
                  onClick={() => setTab('UPI')}
                  className={`py-2 rounded-lg flex items-center justify-center gap-1.5 ${
                    tab === 'UPI' ? 'bg-white dark:bg-[#111C2B] shadow-sm' : 'text-slate-500'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" /> UPI / QR
                </button>
                <button
                  onClick={() => setTab('CARD')}
                  className={`py-2 rounded-lg flex items-center justify-center gap-1.5 ${
                    tab === 'CARD' ? 'bg-white dark:bg-[#111C2B] shadow-sm' : 'text-slate-500'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" /> Debit / RuPay Card
                </button>
              </div>

              {tab === 'UPI' ? (
                <div className="space-y-2 text-xs">
                  <label className="block font-semibold">UPI ID / VPA</label>
                  <input
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247] font-mono"
                  />
                  <p className="text-[11px] text-slate-500">
                    Supports GPay, PhonePe, Paytm, BHIM UPI (Demo Simulator)
                  </p>
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  <label className="block font-semibold">Test Card Number</label>
                  <input
                    readOnly
                    value="4111 •••• •••• 1111 (Demo RuPay)"
                    className="w-full p-2.5 rounded-xl border bg-slate-50 dark:bg-[#0B131E] dark:border-[#223247] font-mono"
                  />
                </div>
              )}

              {error && <div className="text-xs text-red-600">{error}</div>}

              <div className="grid grid-cols-2 gap-2.5 pt-2">
                <button
                  disabled={processing}
                  onClick={() => handleOutcome('SUCCESS')}
                  className="py-2.5 px-3 rounded-xl bg-[#0D7A5F] hover:bg-[#149A79] text-white text-xs font-bold disabled:opacity-50"
                >
                  {processing ? 'Processing...' : 'Simulate Payment Success'}
                </button>
                <button
                  disabled={processing}
                  onClick={() => handleOutcome('FAIL')}
                  className="py-2.5 px-3 rounded-xl border border-red-300 text-red-700 dark:text-red-300 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
                >
                  Simulate Failure
                </button>
              </div>
            </>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-[#223247] flex items-center justify-between text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Lock className="w-3 h-3" /> HMAC-SHA256 Signed Webhook
            </span>
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-[#0D7A5F]" /> Order {order.gateway_order_id}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

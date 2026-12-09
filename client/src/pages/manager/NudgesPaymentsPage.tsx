import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Send,
  Smartphone,
  ShieldAlert,
  CheckCircle2,
  Webhook,
  ExternalLink,
  Clock,
} from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import { formatDateTime, formatINR } from '../../lib/format';
import type { MaskedCase } from '../../types';

export function NudgesPaymentsPage() {
  const [cases, setCases] = useState<MaskedCase[]>([]);
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [channel, setChannel] = useState<'WHATSAPP' | 'SMS' | 'EMAIL'>('WHATSAPP');
  const [language, setLanguage] = useState<'en' | 'hi' | 'mr' | 'kn' | 'gu' | 'ta'>('hi');
  const [templateCode, setTemplateCode] = useState('PAYMENT_LINK');
  const [simulatedHour, setSimulatedHour] = useState<number>(11);

  const [preview, setPreview] = useState<{
    messageBody: string;
    paymentLink: string;
    shortCode?: string;
  } | null>(null);
  const [sendResult, setSendResult] = useState<{
    ok: boolean;
    text: string;
    paymentToken?: string;
    shortCode?: string;
    ruleCode?: string;
  } | null>(null);

  const [recentPayments, setRecentPayments] = useState<{
    attempts: Array<{
      id: string;
      case_id: string;
      borrower_name: string;
      amount: number;
      channel: string;
      gateway_order_id: string;
      payment_token: string;
      status: string;
      case_status: string;
      receipt_no: string | null;
    }>;
    webhooks: Array<{
      id: string;
      event_id: string;
      event_type: string;
      processed_at: string;
    }>;
  }>({ attempts: [], webhooks: [] });
  const [webhookResult, setWebhookResult] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const [cRes, pRes] = await Promise.all([
        apiFetch<{ cases: MaskedCase[] }>('/api/cases?status=OVERDUE&limit=15'),
        apiFetch<typeof recentPayments>('/api/payments/recent'),
      ]);
      setCases(cRes.cases);
      if (cRes.cases.length > 0 && !selectedCaseId) {
        setSelectedCaseId(cRes.cases[0].id);
        setLanguage(cRes.cases[0].language);
      }
      setRecentPayments(pRes);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedCaseId) return;
    apiFetch<{ messageBody: string; paymentLink: string; shortCode?: string }>('/api/nudges/preview', {
      method: 'POST',
      body: JSON.stringify({ caseId: selectedCaseId, channel, language, templateCode }),
    })
      .then(setPreview)
      .catch(() => undefined);
  }, [selectedCaseId, channel, language, templateCode]);

  const handleSendNudge = async () => {
    if (!selectedCaseId) return;
    setSendResult(null);
    try {
      const res = await apiFetch<{
        nudge: { deliveryStatus: string; paymentToken: string; shortCode?: string; costInr: number };
      }>('/api/nudges/send', {
        method: 'POST',
        body: JSON.stringify({
          caseId: selectedCaseId,
          channel,
          language,
          templateCode,
          simulatedHour,
        }),
      });
      setSendResult({
        ok: true,
        text: `Delivered via ${channel} (₹${res.nudge.costInr}) · Status: ${res.nudge.deliveryStatus}`,
        paymentToken: res.nudge.paymentToken,
        shortCode: res.nudge.shortCode,
      });
      loadData();
    } catch (err) {
      const apiErr = err as ApiError;
      setSendResult({
        ok: false,
        text: apiErr.message,
        ruleCode: String(apiErr.data.ruleCode || ''),
      });
    }
  };

  const handleSimulateWebhook = async (
    mode: 'SUCCESS' | 'FAILURE' | 'DUPLICATE_LAST' | 'INVALID_SIG',
    orderId?: string
  ) => {
    setWebhookResult(null);
    try {
      const res = await apiFetch<Record<string, unknown>>('/api/payments/webhook-simulator', {
        method: 'POST',
        body: JSON.stringify({ mode, orderId }),
      });
      setWebhookResult(JSON.stringify(res));
      loadData();
    } catch (err) {
      setWebhookResult(`Rejected: ${(err as Error).message}`);
    }
  };

  const selectedCase = cases.find((c) => c.id === selectedCaseId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#0F2942] dark:text-white">
          Digital Nudge Simulator & Payment Webhook Console
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Multi-language outreach guarded by Compliance Engine + HMAC-SHA256 Razorpay-style Webhook Simulator.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Nudge Composer */}
        <div className="lg:col-span-7 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
              <Send className="w-4 h-4 text-[#0D7A5F]" /> Nudge Simulator
            </h2>
            <span className="text-[11px] text-slate-500">Compliance-checked live</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">Target Case</label>
              <select
                value={selectedCaseId}
                onChange={(e) => setSelectedCaseId(e.target.value)}
                className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.borrowerName} · {c.city} (Overdue now: {formatINR(c.overdueAmount)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Channel</label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as 'WHATSAPP' | 'SMS' | 'EMAIL')}
                className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              >
                <option value="WHATSAPP">WhatsApp (₹0.85)</option>
                <option value="SMS">SMS (₹0.25)</option>
                <option value="EMAIL">Email (₹0.05)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Language</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as typeof language)}
                className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="mr">Marathi (मराठी)</option>
                <option value="kn">Kannada (ಕನ್ನಡ)</option>
                <option value="gu">Gujarati (ગુજરાતી)</option>
                <option value="ta">Tamil (தமிழ்)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Template</label>
              <select
                value={templateCode}
                onChange={(e) => setTemplateCode(e.target.value)}
                className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
              >
                <option value="PAYMENT_LINK">Instant UPI Payment Link</option>
                <option value="REMINDER_SOFT">Soft Reminder</option>
                <option value="RESTRUCTURE_OFFER">Soft-Touch Restructure Offer</option>
                <option value="FIRM_NOTICE">Firm Notice (blocked on hardship)</option>
              </select>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E] border dark:border-[#223247] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              <span className="font-semibold">Simulated Send Hour (IST):</span>
              <span className="font-mono font-bold">{String(simulatedHour).padStart(2, '0')}:00</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSimulatedHour(11)}
                className={`px-2.5 py-1 rounded-lg font-semibold ${
                  simulatedHour === 11 ? 'bg-[#0D7A5F] text-white' : 'bg-slate-200 dark:bg-slate-800'
                }`}
              >
                11:00 (Allowed)
              </button>
              <button
                type="button"
                onClick={() => setSimulatedHour(21)}
                className={`px-2.5 py-1 rounded-lg font-semibold ${
                  simulatedHour === 21 ? 'bg-red-600 text-white' : 'bg-slate-200 dark:bg-slate-800'
                }`}
              >
                21:00 (Quiet Hours Test)
              </button>
            </div>
          </div>

          <button
            onClick={handleSendNudge}
            className="w-full py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#163756] text-white text-xs font-bold flex items-center justify-center gap-2"
          >
            <Send className="w-3.5 h-3.5" /> Dispatch Nudge (Enforce Policy Engine)
          </button>

          {sendResult && (
            <div
              className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                sendResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
                  : 'bg-red-50 border-red-200 text-red-900 dark:bg-red-950/40 dark:border-red-800 dark:text-red-200'
              }`}
            >
              <div className="flex items-start gap-2 font-semibold">
                {sendResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>
                  {sendResult.ruleCode ? `[${sendResult.ruleCode}] ` : ''}
                  {sendResult.text}
                </span>
              </div>
              {(sendResult.shortCode || sendResult.paymentToken) && (
                <Link
                  to={sendResult.shortCode ? `/p/${sendResult.shortCode}` : `/pay/${sendResult.paymentToken}`}
                  className="inline-flex items-center gap-1 font-bold underline"
                >
                  Open Borrower Portal Link <ExternalLink className="w-3 h-3" />
                </Link>
              )}
            </div>
          )}
        </div>

        {/* Phone Preview */}
        <div className="lg:col-span-5 flex justify-center">
          <div className="w-full max-w-[320px] rounded-[2rem] border-8 border-slate-900 bg-slate-100 dark:bg-[#0B131E] shadow-xl overflow-hidden">
            <div className="bg-[#075E54] text-white px-4 py-3 flex items-center gap-2">
              <Smartphone className="w-4 h-4" />
              <div className="text-xs">
                <div className="font-bold">RecoverIQ Care ({channel})</div>
                <div className="text-[10px] text-emerald-100">
                  To: {selectedCase?.borrowerName || 'Borrower'} ({selectedCase?.phoneMasked || 'XXXXXX'})
                </div>
              </div>
            </div>
            <div className="p-4 min-h-[260px] flex flex-col justify-between bg-[#ECE5DD] dark:bg-[#0F1B29]">
              <div className="bg-white dark:bg-[#111C2B] p-3 rounded-2xl rounded-tl-none shadow-sm text-xs leading-relaxed text-slate-800 dark:text-slate-100 break-words">
                {preview?.messageBody || 'Select a case to preview localized borrower message...'}
              </div>
              {preview?.paymentLink && (
                <div className="mt-3 text-center">
                  <Link
                    to={preview.paymentLink.replace(/^https?:\/\/[^/]+/, '')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0D7A5F] text-white text-[11px] font-semibold"
                  >
                    Preview Borrower Pay Page <ExternalLink className="w-3 h-3" />
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Webhook Simulator Panel */}
      <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#0F2942] dark:text-white flex items-center gap-2">
              <Webhook className="w-4 h-4 text-indigo-600" /> Payment Webhook Simulator (Dev Panel)
            </h2>
            <p className="text-xs text-slate-500">
              Cases stay PAYMENT_PENDING until a verified HMAC-SHA256 webhook arrives. Replay tests idempotency.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              onClick={() => handleSimulateWebhook('SUCCESS')}
              className="px-3 py-1.5 rounded-lg bg-[#0D7A5F] text-white font-semibold"
            >
              Fire Valid Success
            </button>
            <button
              onClick={() => handleSimulateWebhook('FAILURE')}
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-semibold"
            >
              Fire Failure
            </button>
            <button
              onClick={() => handleSimulateWebhook('DUPLICATE_LAST')}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold"
            >
              Replay Duplicate Event
            </button>
            <button
              onClick={() => handleSimulateWebhook('INVALID_SIG')}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold"
            >
              Test Bad Signature
            </button>
          </div>
        </div>

        {webhookResult && (
          <pre className="p-3 rounded-xl bg-slate-900 text-emerald-300 text-xs overflow-x-auto font-mono">
            {webhookResult}
          </pre>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="border rounded-xl dark:border-[#223247] overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 dark:bg-[#0B131E] font-bold">
              Recent Payment Attempts
            </div>
            <div className="max-h-56 overflow-y-auto divide-y dark:divide-[#223247]">
              {recentPayments.attempts.map((a) => (
                <div key={a.id} className="p-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      {a.borrower_name} ({formatINR(a.amount)})
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {a.gateway_order_id} · Case: {a.case_status}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded font-semibold ${
                        a.status === 'CAPTURED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : a.status === 'FAILED'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-indigo-100 text-indigo-800'
                      }`}
                    >
                      {a.status}
                    </span>
                    {a.status === 'PENDING' && (
                      <button
                        onClick={() => handleSimulateWebhook('SUCCESS', a.gateway_order_id)}
                        className="px-2 py-1 rounded bg-[#0F2942] text-white text-[11px]"
                      >
                        Settle
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="border rounded-xl dark:border-[#223247] overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 dark:bg-[#0B131E] font-bold">
              Verified Webhook Events Log
            </div>
            <div className="max-h-56 overflow-y-auto divide-y dark:divide-[#223247]">
              {recentPayments.webhooks.map((w) => (
                <div key={w.id} className="p-2.5 flex items-center justify-between">
                  <div>
                    <div className="font-mono font-semibold">{w.event_id}</div>
                    <div className="text-[11px] text-slate-500">{w.event_type}</div>
                  </div>
                  <span className="text-[11px] text-slate-500">{formatDateTime(w.processed_at)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

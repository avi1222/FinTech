import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X, Clock, RotateCcw, WifiOff, AlertTriangle, Webhook, Sparkles } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { useOffline } from '../../context/OfflineContext';

export function DemoModeDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { simulatedOffline, toggleSimulatedOffline } = useOffline();
  const [clockInfo, setClockInfo] = useState<{
    simulatedDate: string;
    simulatedIstHour: number;
    clockState: { offsetDays: number; overrideHour: number | null };
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadClock = () => {
    apiFetch<typeof clockInfo>('/api/demo/clock')
      .then(setClockInfo)
      .catch(() => undefined);
  };

  useEffect(() => {
    if (open) loadClock();
  }, [open]);

  if (!open) return null;

  const advanceTime = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await apiFetch<{
        simulatedDate: string;
        simulatedIstHour: number;
        sweep: { brokenPromisesMarked: number; casesEscalated: number };
      }>('/api/demo/time-machine', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setStatusMsg(
        `Clock: ${res.simulatedDate} (${String(res.simulatedIstHour).padStart(
          2,
          '0'
        )}:00 IST) · Sweep: ${res.sweep.brokenPromisesMarked} broken PTPs, ${
          res.sweep.casesEscalated
        } escalations.`
      );
      loadClock();
    } finally {
      setBusy(false);
    }
  };

  const handleTamper = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/demo/tamper-audit', {
        method: 'POST',
      });
      setStatusMsg(res.message);
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/demo/reset', { method: 'POST' });
      setStatusMsg('Dataset reset to 3,000 synthetic accounts & clean audit chain.');
      loadClock();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-sm">
      <div className="w-full max-w-md bg-white dark:bg-[#111C2B] h-full shadow-2xl border-l border-slate-200 dark:border-[#223247] flex flex-col">
        <div className="px-5 py-4 bg-[#0F2942] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span className="font-bold text-sm">Executive Demo Mode</span>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {statusMsg && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200 font-medium">
              {statusMsg}
            </div>
          )}

          {/* Time Machine */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-[#223247] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#0D7A5F]" /> Time Machine
              </span>
              {clockInfo && (
                <span className="font-mono text-[11px] text-slate-500">
                  {clockInfo.simulatedDate} · {String(clockInfo.simulatedIstHour).padStart(2, '0')}:00 IST
                </span>
              )}
            </div>
            <p className="text-slate-500">
              Advance simulated date to trigger Promise-to-Pay breaks & manager escalations live.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                disabled={busy}
                onClick={() => advanceTime({ advanceDays: 1 })}
                className="px-3 py-1.5 rounded-lg bg-[#0F2942] text-white font-semibold"
              >
                +1 Day
              </button>
              <button
                disabled={busy}
                onClick={() => advanceTime({ advanceDays: 3 })}
                className="px-3 py-1.5 rounded-lg bg-[#0F2942] text-white font-semibold"
              >
                +3 Days
              </button>
              <button
                disabled={busy}
                onClick={() => advanceTime({ advanceDays: 7 })}
                className="px-3 py-1.5 rounded-lg bg-[#0F2942] text-white font-semibold"
              >
                +7 Days
              </button>
              <button
                disabled={busy}
                onClick={() => advanceTime({ overrideHour: 21 })}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold"
              >
                Set 21:00 IST
              </button>
              <button
                disabled={busy}
                onClick={() => advanceTime({ reset: true })}
                className="px-3 py-1.5 rounded-lg border font-semibold"
              >
                Reset Clock
              </button>
            </div>
          </div>

          {/* Quick Toggles & Links */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={toggleSimulatedOffline}
              className={`p-3 rounded-xl border font-semibold flex items-center justify-center gap-1.5 ${
                simulatedOffline
                  ? 'bg-amber-500 text-slate-950 border-amber-500'
                  : 'border-slate-200 dark:border-[#223247]'
              }`}
            >
              <WifiOff className="w-4 h-4" />
              <span>{simulatedOffline ? 'Offline: ON' : 'Simulate Offline'}</span>
            </button>
            <Link
              to="/nudges-payments"
              onClick={onClose}
              className="p-3 rounded-xl border border-slate-200 dark:border-[#223247] font-semibold flex items-center justify-center gap-1.5 hover:border-[#0D7A5F]"
            >
              <Webhook className="w-4 h-4 text-indigo-600" /> Webhook Sim
            </Link>
            <button
              disabled={busy}
              onClick={handleTamper}
              className="p-3 rounded-xl border border-red-300 text-red-700 dark:text-red-300 font-semibold flex items-center justify-center gap-1.5"
            >
              <AlertTriangle className="w-4 h-4" /> Tamper Audit Row
            </button>
            <button
              disabled={busy}
              onClick={handleResetDemo}
              className="p-3 rounded-xl border border-slate-300 dark:border-[#223247] font-semibold flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-4 h-4" /> Reset 3,000 Cases
            </button>
          </div>

          {/* Guided 5-minute Demo Script */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B131E] border border-slate-200 dark:border-[#223247] space-y-2">
            <div className="font-bold text-[#0F2942] dark:text-white">
              Guided 5-Minute Hackathon Demo Script
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-600 dark:text-slate-300">
              <li>
                <strong>Intake &amp; Dedupe:</strong> Open <em>Cases &amp; Intake</em>, download sample CSV, upload it &rarr; 12 loaded, 8 duplicates skipped, 2 errors.
              </li>
              <li>
                <strong>Hindi/Marathi Voice Note &amp; Sentiment Map:</strong> Open any case, click Sample Hindi/Marathi note &rarr; Extract &rarr; Confirm &rarr; check <em>Sentiment Map</em> bubble update.
              </li>
              <li>
                <strong>Compliance Guard:</strong> Open <em>Nudges &amp; Payments</em>, set 21:00 &rarr; blocked by <code>RBI_QUIET_HOURS</code>.
              </li>
              <li>
                <strong>Payment State Machine:</strong> Open checkout link &rarr; Simulate Success &rarr; HMAC webhook settles case &rarr; Replay Duplicate &rarr; ignored idempotently.
              </li>
              <li>
                <strong>Time Machine &amp; Audit Chain:</strong> Click <em>+3 Days</em> above to trigger broken PTP escalations, then <em>Tamper Audit Row</em> &rarr; <em>Audit Trail</em> &rarr; Verify Integrity catches the exact row.
              </li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}

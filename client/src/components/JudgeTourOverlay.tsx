import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export interface TourStep {
  title: string;
  route: string;
  roleEmail?: string;
  summary: string;
  lookFor: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    title: '1. Explainable Risk & Priority Ranking',
    route: '/cases',
    roleEmail: 'exec@recoveriq.in',
    summary: 'Bounded 0–100 risk scoring with diminishing returns separates Risk from Priority (Risk × Value × Contactability × Policy).',
    lookFor: 'Notice Priority #1 rank, Next Best Action, and top 3 reason codes on every row.',
  },
  {
    title: '2. Channel Routing & Hardship Care Queue',
    route: '/agent',
    roleEmail: 'agent.pune1@recoveriq.in',
    summary: 'Agents see a clean 390px PWA partitioned into Priority Queue, Care Queue (soft-touch only), On hold (dispute), Awaiting confirmation, and Promise tracker.',
    lookFor: 'Switch between Priority Queue and Care Queue tabs.',
  },
  {
    title: '3. Compliance-as-Code Gate',
    route: '/compliance',
    roleEmail: 'exec@recoveriq.in',
    summary: 'Every outbound nudge, call, and visit passes a single deterministic policy engine: 0 violations reach borrowers.',
    lookFor: 'Policy pass rate, Attempts blocked (prevented), and active RBI-aligned rules.',
  },
  {
    title: '4. Offline-First Field Sync Queue',
    route: '/agent/checkins',
    roleEmail: 'agent.pune1@recoveriq.in',
    summary: 'Field visits and calls queue safely in IndexedDB when offline and replay with X-Idempotency-Key for zero duplicates.',
    lookFor: 'Tap Online/Offline Sim in the top bar or review the Sync tab.',
  },
  {
    title: '5. Multilingual Voice & Verbatim Notes (Hero Case)',
    route: '/agent/cases/case-0001',
    roleEmail: 'agent.pune1@recoveriq.in',
    summary: 'Hero Case (Rajesh Deshmukh, Nashik, Marathi job-loss): agents capture verbatim statements in 6 languages, extract insights, and confirm before saving.',
    lookFor: 'Inspect the Marathi job-loss note and test "Capture Borrower\'s Exact Words".',
  },
  {
    title: '6. Hardship Soft-Touch Routing',
    route: '/cases/case-0001',
    roleEmail: 'exec@recoveriq.in',
    summary: 'Hardship-flagged borrowers like Rajesh Deshmukh move automatically to Assisted/Restructure Care Queue and harsh templates are blocked.',
    lookFor: 'Notice ASSISTED_RESTRUCTURE channel badge, soft-touch NBA, and Trail tab.',
  },
  {
    title: '7. Payment Pending → Signed Webhook → PAID',
    route: '/nudges-payments',
    roleEmail: 'exec@recoveriq.in',
    summary: 'Payments stay PAYMENT_PENDING until an HMAC-SHA256 signed gateway webhook confirms settlement; duplicate replays are idempotently ignored.',
    lookFor: 'Try Dispatch Nudge at 21:00 (blocked) vs 11:00, then open the /p/ short portal link.',
  },
  {
    title: '8. Tamper-Evident Audit Chain Verification',
    route: '/audit',
    roleEmail: 'exec@recoveriq.in',
    summary: 'Every state change appends to a SHA-256 hash chain with thousands of seeded entries verified in milliseconds.',
    lookFor: 'Check the entry count and millisecond verification badge.',
  },
  {
    title: '9. Live Tamper Detection & Chain Restore',
    route: '/audit',
    roleEmail: 'exec@recoveriq.in',
    summary: 'Simulate a silent database edit to watch SHA-256 verification pinpoint the exact broken sequence number, then restore.',
    lookFor: 'Click "Demo: Tamper Row", then "Verify Integrity", then "Restore Chain".',
  },
  {
    title: '10. Multilingual India Sentiment Map',
    route: '/sentiment',
    roleEmail: 'exec@recoveriq.in',
    summary: 'Three-way Positive/Neutral/Negative sentiment aggregated from 48+ distinct quotes with 30-day trend and city drill-down.',
    lookFor: 'Click any city bubble or state card to inspect verbatim quotes.',
  },
  {
    title: '11. Executive Control Tower & Daily Briefing',
    route: '/dashboard',
    roleEmail: 'exec@recoveriq.in',
    summary: 'Real-time recovery vs target, fully loaded Cost per ₹100 recovered, promise-kept rate, field map, and auto-generated briefing.',
    lookFor: 'Inspect the Daily Briefing and editable Cost Assumptions.',
  },
];

export function JudgeTourOverlay({
  open,
  stepIndex,
  onStepChange,
  onClose,
}: {
  open: boolean;
  stepIndex: number;
  onStepChange: (next: number) => void;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { user, login } = useAuth();

  if (!open) return null;
  const step = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];

  const goToStep = async (nextIdx: number) => {
    const target = TOUR_STEPS[nextIdx];
    if (!target) return;
    if (target.roleEmail && user?.email !== target.roleEmail) {
      await login(target.roleEmail, 'RecoverIQ@2026');
    }
    onStepChange(nextIdx);
    navigate(target.route);
  };

  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-md w-[calc(100vw-2rem)] bg-[#0F2942] text-white border border-amber-400/60 rounded-2xl shadow-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-300">
          <Sparkles className="w-4 h-4" /> Judge Mode Tour ({stepIndex + 1}/{TOUR_STEPS.length})
        </span>
        <button
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-white/10 text-slate-300"
          aria-label="Skip tour"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div>
        <div className="font-bold text-sm">{step.title}</div>
        <p className="text-xs text-slate-200 mt-1">{step.summary}</p>
        <div className="text-[11px] text-emerald-300 mt-1.5 font-medium">
          Look for: {step.lookFor}
        </div>
      </div>

      <div className="flex items-center justify-between pt-1">
        <button
          disabled={stepIndex <= 0}
          onClick={() => goToStep(stepIndex - 1)}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40"
        >
          <ChevronLeft className="w-3.5 h-3.5" /> Back
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={onClose}
            className="px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white"
          >
            Skip tour
          </button>
          {stepIndex < TOUR_STEPS.length - 1 ? (
            <button
              onClick={() => goToStep(stepIndex + 1)}
              className="px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-[#0D7A5F] text-white text-xs font-bold"
            >
              Finish Tour
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

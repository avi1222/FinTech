import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Sparkles,
  RotateCcw,
  ArrowRight,
  CheckCircle2,
  Lock,
  Moon,
  Sun,
  Play,
  Layers,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiFetch } from '../lib/api';
import { formatINRCompact } from '../lib/format';

interface PublicSummary {
  tagline: string;
  totalCases: number;
  paidCases: number;
  recoveredInr: number;
  collectionRate: number;
  promiseKeptRate: number | null;
  auditCount: number;
  blockedViolations: number;
  violationsReachingBorrowers: number;
}

const JOURNEY_STEPS = [
  { label: 'Overdue', detail: 'CSV/API intake + deduplication' },
  { label: 'Scored', detail: 'Bounded risk + priority rank' },
  { label: 'Routed', detail: 'Digital vs Field vs Care Queue' },
  { label: 'Contacted', detail: 'Compliance-gated 6-lang outreach' },
  { label: 'Promise', detail: 'Grace-aware PTP lifecycle' },
  { label: 'Paid', detail: 'PAYMENT_PENDING → HMAC webhook' },
  { label: 'Audited', detail: 'SHA-256 hash-chained dossier' },
];

const ROLE_CARDS = [
  {
    title: 'Executive (CRO)',
    email: 'exec@recoveriq.in',
    route: '/dashboard',
    scope: 'All 5 states · Control Tower · Impact & Scale · Demo Mode',
    badge: 'bg-[#0F2942] text-white',
  },
  {
    title: 'Level-1 Manager',
    email: 'l1.west@recoveriq.in',
    route: '/dashboard',
    scope: 'Maharashtra, Gujarat & Delhi NCR · Policy & Model Review',
    badge: 'bg-indigo-600 text-white',
  },
  {
    title: 'Level-2 Manager',
    email: 'l2.pune@recoveriq.in',
    route: '/allocation',
    scope: 'Pune, Nagpur & Nashik team · Rebalance & Dispute SLA',
    badge: 'bg-blue-600 text-white',
  },
  {
    title: 'Field Agent (PWA)',
    email: 'agent.pune1@recoveriq.in',
    route: '/agent',
    scope: '390px Offline-First PWA · Route Planner · Voice Notes',
    badge: 'bg-[#0D7A5F] text-white',
  },
];

export function LandingPage({ onStartTour }: { onStartTour: () => void }) {
  const { user, login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const [summary, setSummary] = useState<PublicSummary | null>(null);
  const [activeStage, setActiveStage] = useState(0);
  const [busyRole, setBusyRole] = useState<string | null>(null);
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  const loadSummary = () => {
    fetch('/api/public/summary')
      .then((r) => r.json())
      .then(setSummary)
      .catch(() => undefined);
  };

  useEffect(() => {
    loadSummary();
    const timer = setInterval(() => {
      setActiveStage((s) => (s + 1) % JOURNEY_STEPS.length);
    }, 1800);
    return () => clearInterval(timer);
  }, []);

  const handleRoleEnter = async (email: string, route: string) => {
    setBusyRole(email);
    try {
      await login(email, 'RecoverIQ@2026');
      navigate(route);
    } finally {
      setBusyRole(null);
    }
  };

  const handleResetDemo = async () => {
    if (user?.role !== 'EXECUTIVE') {
      setResetMsg('Executive login required to reset demo data.');
      return;
    }
    if (!window.confirm('Reset the synthetic demo database back to 3,000 seeded accounts?')) {
      return;
    }
    setResetting(true);
    setResetMsg(null);
    try {
      const data = await apiFetch<{ message?: string }>('/api/public/reset-demo', {
        method: 'POST',
      });
      setResetMsg(data.message || 'Demo dataset reset cleanly.');
      loadSummary();
    } catch (err) {
      setResetMsg((err as Error).message || 'Failed to reset demo dataset.');
    } finally {
      setResetting(false);
    }
  };

  const handleJudgeTour = async () => {
    await login('exec@recoveriq.in', 'RecoverIQ@2026');
    onStartTour();
    navigate('/cases');
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B131E] text-[#0F2942] dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-200 dark:border-[#223247] bg-white/90 dark:bg-[#111C2B]/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0F2942] text-white flex items-center justify-center font-extrabold text-lg">
              R
            </div>
            <div>
              <div className="font-extrabold text-base leading-tight">RecoverIQ</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Quasar 5.0 FinTech · Ethical AI Debt Collections
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user?.role === 'EXECUTIVE' && (
              <button
                onClick={handleResetDemo}
                disabled={resetting}
                className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-[#223247] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
                <span>{resetting ? 'Resetting...' : 'Reset demo'}</span>
              </button>
            )}
            <button
              onClick={toggleTheme}
              className="p-2 rounded-xl border border-slate-200 dark:border-[#223247]"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <Link
              to="/login"
              className="px-3.5 py-1.5 rounded-xl bg-[#0F2942] text-white text-xs font-semibold hover:bg-[#163756]"
            >
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-10">
        {resetMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{resetMsg}</span>
          </div>
        )}

        {/* Hero */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-[#0D7A5F] dark:text-emerald-300">
              <ShieldCheck className="w-4 h-4" />
              Aligned with RBI fair-practice principles (rules configurable, simulated)
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight text-[#0F2942] dark:text-white">
              One case. One trail. Full visibility.
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-2xl">
              RecoverIQ unifies explainable risk &amp; priority scoring, hard-gated compliance checks, an offline-first Field Agent PWA, multilingual voice notes, and a SHA-256 tamper-evident ledger for Indian banks and NBFCs.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={handleJudgeTour}
                className="px-5 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm inline-flex items-center gap-2 shadow-sm transition"
              >
                <Sparkles className="w-4 h-4" /> Launch Judge Mode (11-Step Tour)
              </button>
              <button
                onClick={() => handleRoleEnter('exec@recoveriq.in', '/dashboard')}
                className="px-5 py-3 rounded-xl bg-[#0D7A5F] hover:bg-[#149A79] text-white font-bold text-sm inline-flex items-center gap-2 transition"
              >
                <Play className="w-4 h-4" /> Open Control Tower
              </button>
            </div>
          </div>

          {/* 3 Live Numbers from SQLite */}
          <div className="lg:col-span-5 grid grid-cols-1 gap-3">
            <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500">Live Portfolio &amp; Recovered (Synthetic)</div>
                <div className="text-2xl font-extrabold tabular-nums mt-0.5">
                  {summary ? `${summary.totalCases.toLocaleString('en-IN')} cases · ${formatINRCompact(summary.recoveredInr)}` : '3,000 cases'}
                </div>
                <div className="text-[11px] text-[#0D7A5F] font-semibold mt-0.5">
                  {summary ? `${summary.collectionRate}% settled · PTP kept ${summary.promiseKeptRate ?? 'N/A'}%` : 'Loading live DB metrics...'}
                </div>
              </div>
              <Layers className="w-8 h-8 text-[#0D7A5F] opacity-80" />
            </div>

            <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500">Compliance Gate Violations Reaching Borrowers</div>
                <div className="text-2xl font-extrabold text-[#0D7A5F] tabular-nums mt-0.5">
                  {summary ? `${summary.violationsReachingBorrowers} (100% blocked)` : '0 (100% blocked)'}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {summary ? `${summary.blockedViolations} risky attempts prevented automatically` : ''}
                </div>
              </div>
              <ShieldCheck className="w-8 h-8 text-[#0D7A5F] opacity-80" />
            </div>

            <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500">SHA-256 Hash-Chained Audit Ledger</div>
                <div className="text-2xl font-extrabold tabular-nums mt-0.5">
                  {summary ? `${summary.auditCount.toLocaleString('en-IN')} entries` : '6,000+ entries'}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Every intake, unmask, compliance decision &amp; webhook signed
                </div>
              </div>
              <Lock className="w-8 h-8 text-[#0F2942] dark:text-slate-300 opacity-80" />
            </div>
          </div>
        </section>

        {/* Animated Case Journey */}
        <section className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500">
              End-to-End Auditable Case Journey
            </h2>
            <span className="text-xs text-[#0D7A5F] font-semibold">
              Step {activeStage + 1} of {JOURNEY_STEPS.length}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {JOURNEY_STEPS.map((step, i) => {
              const isActive = i === activeStage;
              const isPast = i < activeStage;
              return (
                <button
                  key={step.label}
                  onClick={() => setActiveStage(i)}
                  className={`text-left p-3 rounded-xl border transition-all ${
                    isActive
                      ? 'bg-[#0F2942] text-white border-[#0F2942] shadow-md scale-[1.02]'
                      : isPast
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                        : 'bg-slate-50 dark:bg-[#0B131E] border-slate-200 dark:border-[#223247]'
                  }`}
                >
                  <div className="text-[10px] font-mono opacity-75">0{i + 1}</div>
                  <div className="font-bold text-sm mt-0.5">{step.label}</div>
                  <div className={`text-[11px] mt-1 leading-snug ${isActive ? 'text-slate-200' : 'text-slate-500'}`}>
                    {step.detail}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* One-click Role Cards */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">One-Click Role Views (Synthetic Demo Credentials)</h2>
            <span className="text-xs text-slate-500 font-mono">Password: RecoverIQ@2026</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {ROLE_CARDS.map((card) => (
              <button
                key={card.email}
                disabled={busyRole !== null}
                onClick={() => handleRoleEnter(card.email, card.route)}
                className="text-left bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] hover:border-[#0D7A5F] rounded-2xl p-4 space-y-3 transition shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${card.badge}`}>
                    {card.title}
                  </span>
                  <ArrowRight className="w-4 h-4 text-slate-400" />
                </div>
                <div>
                  <div className="text-xs font-mono font-semibold">{card.email}</div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{card.scope}</p>
                </div>
                <div className="text-xs font-bold text-[#0D7A5F]">
                  {busyRole === card.email ? 'Signing in...' : 'Enter Workspace →'}
                </div>
              </button>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-[#223247] py-4 text-center text-xs text-slate-500">
        RecoverIQ · One case. One trail. Full visibility. · Synthetic data / simulated gateway and messaging
      </footer>
    </div>
  );
}

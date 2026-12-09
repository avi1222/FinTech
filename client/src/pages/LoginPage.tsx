import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, Lock, ArrowRight, Moon, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const DEMO_ACCOUNTS = [
  {
    role: 'Executive (CRO)',
    email: 'exec@recoveriq.in',
    scope: 'All 5 states · 3,000 accounts · Demo Mode',
    badge: 'bg-[#0F2942] text-white',
  },
  {
    role: 'Level-1 Manager',
    email: 'l1.west@recoveriq.in',
    scope: 'Maharashtra, Gujarat & Delhi NCR',
    badge: 'bg-indigo-600 text-white',
  },
  {
    role: 'Level-2 Manager',
    email: 'l2.pune@recoveriq.in',
    scope: 'Pune, Nagpur & Nashik team (9 agents)',
    badge: 'bg-blue-600 text-white',
  },
  {
    role: 'Field Agent (Pune)',
    email: 'agent.pune1@recoveriq.in',
    scope: 'Mobile-first PWA · Pin-code cluster',
    badge: 'bg-[#0D7A5F] text-white',
  },
  {
    role: 'Field Agent (Bengaluru)',
    email: 'agent.blr1@recoveriq.in',
    scope: 'Mobile-first PWA · Isolation test',
    badge: 'bg-teal-600 text-white',
  },
];

export function LoginPage() {
  const { login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const [email, setEmail] = useState('exec@recoveriq.in');
  const [password, setPassword] = useState('RecoverIQ@2026');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (targetEmail: string, targetPass: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const u = await login(targetEmail, targetPass);
      navigate(u.role === 'AGENT' ? '/agent' : '/dashboard');
    } catch (err) {
      setError((err as Error).message || 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B131E] flex flex-col justify-between p-4 sm:p-8">
      <div className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0F2942] text-white flex items-center justify-center font-extrabold text-lg">
            R
          </div>
          <div>
            <div className="font-bold text-[#0F2942] dark:text-white leading-tight">RecoverIQ</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              One case. One trail. Full visibility.
            </div>
          </div>
        </div>
        <button
          onClick={toggleTheme}
          className="p-2 rounded-xl border border-slate-200 dark:border-[#223247] bg-white dark:bg-[#111C2B] text-slate-600 dark:text-slate-300"
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      <div className="max-w-5xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-6 shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0D7A5F] dark:text-[#22B08B] mb-2">
            <ShieldCheck className="w-4 h-4" />
            <span>Aligned with RBI fair-practice principles (rules configurable, simulated) · Synthetic Demo Dataset</span>
          </div>
          <h1 className="text-2xl font-bold text-[#0F2942] dark:text-white">
            Sign in to RecoverIQ
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Role-scoped access for Indian bank & NBFC collections teams.
          </p>

          <form
            className="mt-6 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              handleLogin(email, password);
            }}
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Work email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#0B131E] text-sm focus:outline-none focus:ring-2 focus:ring-[#0D7A5F]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-[#223247] bg-white dark:bg-[#0B131E] text-sm focus:outline-none focus:ring-2 focus:ring-[#0D7A5F]"
                />
                <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0F2942] hover:bg-[#163756] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-2xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#0F2942] dark:text-white">
                One-click demo logins
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All demo accounts use password <code className="font-mono">RecoverIQ@2026</code>
              </p>
            </div>
            <span className="text-xs px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 font-medium">
              3,000 synthetic accounts
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                disabled={submitting}
                onClick={() => handleLogin(acc.email, 'RecoverIQ@2026')}
                className="text-left p-3.5 rounded-xl border border-slate-200 dark:border-[#223247] hover:border-[#0D7A5F] dark:hover:border-[#22B08B] bg-slate-50/70 dark:bg-[#0B131E]/60 transition flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`px-2 py-0.5 rounded-md text-xs font-semibold ${acc.badge}`}>
                    {acc.role}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {acc.email}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {acc.scope}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-5xl w-full mx-auto text-center text-xs text-slate-500 dark:text-slate-400">
        RecoverIQ · Quasar 5.0 FinTech Prototype · All borrower data is 100% synthetic & PII-masked by default
      </div>
    </div>
  );
}

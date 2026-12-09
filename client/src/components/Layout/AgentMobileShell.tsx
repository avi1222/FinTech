import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Briefcase,
  Wifi,
  WifiOff,
  RefreshCw,
  LogOut,
  Moon,
  Sun,
  Award,
  Cloud,
  Navigation,
  Download,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useOffline } from '../../context/OfflineContext';
import { useTheme } from '../../context/ThemeContext';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function AgentMobileShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);
  const {
    isOffline,
    simulatedOffline,
    toggleSimulatedOffline,
    queuedActions,
    syncing,
    lastSyncMessage,
    syncNow,
  } = useOffline();
  const location = useLocation();

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B131E] pb-20 flex flex-col">
      {/* Top compact header */}
      <header className="sticky top-0 z-30 bg-[#0F2942] text-white px-4 py-3 shadow-sm">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-base tracking-tight">RecoverIQ</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/15 font-medium">
                Field PWA
              </span>
            </div>
            <p className="text-[11px] text-slate-300 truncate">{user?.name}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={toggleSimulatedOffline}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                simulatedOffline
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
              title="Toggle Simulate Offline mode"
            >
              {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
              <span>{simulatedOffline ? 'Offline Sim' : 'Online'}</span>
            </button>
            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              onClick={logout}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Offline & Sync status banner */}
      {(isOffline || queuedActions.length > 0 || lastSyncMessage) && (
        <div
          className={`px-4 py-2 text-xs font-medium border-b ${
            isOffline
              ? 'bg-amber-100 text-amber-950 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800'
              : queuedActions.length > 0
                ? 'bg-blue-50 text-blue-900 border-blue-200 dark:bg-blue-950/50 dark:text-blue-200 dark:border-blue-800'
                : 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800'
          }`}
        >
          <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
            <span>
              {isOffline
                ? `Offline mode active — ${queuedActions.length} action${
                    queuedActions.length === 1 ? '' : 's'
                  } queued in IndexedDB`
                : queuedActions.length > 0
                  ? `${queuedActions.length} queued offline action${
                      queuedActions.length === 1 ? '' : 's'
                    } ready to sync`
                  : lastSyncMessage}
            </span>
            {!isOffline && queuedActions.length > 0 && (
              <button
                onClick={() => syncNow()}
                disabled={syncing}
                className="px-2.5 py-1 rounded-md bg-blue-600 text-white font-semibold flex items-center gap-1 shrink-0"
              >
                <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Syncing...' : 'Sync now'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-xl w-full mx-auto px-3.5 py-4 space-y-3">
        {installPrompt && (
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2">
            <span>Install RecoverIQ Field PWA for offline use</span>
            <button
              onClick={async () => {
                await installPrompt.prompt();
                setInstallPrompt(null);
              }}
              className="px-2.5 py-1 rounded-lg bg-[#0D7A5F] text-white font-semibold inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" /> Install
            </button>
          </div>
        )}
        {children}
      </main>

      <footer className="max-w-xl w-full mx-auto px-4 pb-3 text-center text-[10px] text-slate-500">
        Synthetic data / simulated gateway and messaging
      </footer>

      {/* Thumb-friendly Bottom Navigation (360px safe) */}
      <nav className="fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-[#111C2B] border-t border-slate-200 dark:border-[#223247] safe-area-inset-bottom">
        <div className="max-w-xl mx-auto grid grid-cols-4 h-16">
          <Link
            to="/agent"
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
              location.pathname === '/agent' || location.pathname.startsWith('/agent/cases/')
                ? 'text-[#0D7A5F] dark:text-[#22B08B]'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Briefcase className="w-5 h-5" />
            <span>Worklist</span>
          </Link>
          <Link
            to="/agent/route"
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
              location.pathname === '/agent/route'
                ? 'text-[#0D7A5F] dark:text-[#22B08B]'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Navigation className="w-5 h-5" />
            <span>Route</span>
          </Link>
          <Link
            to="/agent/checkins"
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
              location.pathname === '/agent/checkins'
                ? 'text-[#0D7A5F] dark:text-[#22B08B]'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Cloud className="w-5 h-5" />
            <span>Sync ({queuedActions.length})</span>
          </Link>
          <Link
            to="/agent/progress"
            className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
              location.pathname === '/agent/progress'
                ? 'text-[#0D7A5F] dark:text-[#22B08B]'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Award className="w-5 h-5" />
            <span>Progress</span>
          </Link>
        </div>
      </nav>
    </div>
  );
}

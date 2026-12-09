import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FolderKanban,
  GitBranch,
  Map,
  Send,
  ShieldCheck,
  FileSearch,
  Trophy,
  SlidersHorizontal,
  Settings,
  LogOut,
  Moon,
  Sun,
  Menu,
  X,
  Sparkles,
  Calculator,
  Server,
  Search,
  Compass,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Control Tower', icon: LayoutDashboard, roles: ['L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'] },
  { to: '/cases', label: 'Cases & Intake', icon: FolderKanban, roles: ['L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'] },
  { to: '/allocation', label: 'Allocation', icon: GitBranch, roles: ['L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'] },
  { to: '/sentiment', label: 'Sentiment Map', icon: Map, roles: ['L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'] },
  { to: '/nudges-payments', label: 'Nudges & Payments', icon: Send, roles: ['L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'] },
  { to: '/compliance', label: 'Compliance', icon: ShieldCheck, roles: ['L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'] },
  { to: '/audit', label: 'Audit Trail', icon: FileSearch, roles: ['L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'] },
  { to: '/leaderboard', label: 'Leaderboard', icon: Trophy, roles: ['L2_MANAGER', 'L1_MANAGER', 'EXECUTIVE'] },
  { to: '/model-review', label: 'Model Review', icon: SlidersHorizontal, roles: ['L1_MANAGER', 'EXECUTIVE'] },
  { to: '/simulator', label: 'Impact Simulator', icon: Calculator, roles: ['L1_MANAGER', 'EXECUTIVE'] },
  { to: '/scale', label: 'Scale & Load Test', icon: Server, roles: ['L1_MANAGER', 'EXECUTIVE'] },
  { to: '/settings', label: 'Settings', icon: Settings, roles: ['L1_MANAGER', 'EXECUTIVE'] },
  { to: '/demo-check', label: 'Demo Self-Check', icon: Sparkles, roles: ['EXECUTIVE'] },
];

export function DesktopShell({
  children,
  onOpenDemoDrawer,
  onStartTour,
}: {
  children: React.ReactNode;
  onOpenDemoDrawer?: () => void;
  onStartTour?: () => void;
}) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const visibleNav = NAV_ITEMS.filter((item) => user && item.roles.includes(user.role));

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalSearch.trim()) return;
    navigate(`/cases?search=${encodeURIComponent(globalSearch.trim())}`);
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] dark:bg-[#0B131E] flex">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#0F2942] text-slate-100 flex flex-col transition-transform lg:translate-x-0 lg:static ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <Link to="/" className="block">
            <div className="text-lg font-extrabold tracking-tight text-white">RecoverIQ</div>
            <div className="text-[11px] text-slate-300">One case. One trail. Full visibility.</div>
          </Link>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-lg hover:bg-white/10"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active =
              location.pathname === item.to ||
              (item.to === '/cases' && location.pathname.startsWith('/cases/'));
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition ${
                  active
                    ? 'bg-[#0D7A5F] text-white shadow-sm'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-2.5">
          {onStartTour && (
            <button
              onClick={onStartTour}
              className="w-full py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs flex items-center justify-center gap-2 transition"
            >
              <Compass className="w-4 h-4 text-amber-300" /> Guided Judge Tour
            </button>
          )}
          {user?.role === 'EXECUTIVE' && onOpenDemoDrawer && (
            <button
              onClick={onOpenDemoDrawer}
              className="w-full py-2 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition"
            >
              <Sparkles className="w-4 h-4" /> Executive Demo Mode
            </button>
          )}
          <div className="text-xs">
            <div className="font-semibold text-white truncate">{user?.name}</div>
            <div className="text-slate-400 text-[11px] leading-snug">
              {user?.role === 'EXECUTIVE'
                ? 'Executive, All Portfolios (5 States)'
                : user?.role === 'L1_MANAGER'
                  ? `L1 Manager, ${
                      user.regionStates?.length
                        ? user.regionStates.join(' + ')
                        : user.state || 'Assigned Region'
                    }`
                  : user?.role === 'L2_MANAGER'
                    ? `L2 Manager, ${user.city || user.state || 'Assigned Branch'}`
                    : `Agent, ${user?.city || user?.state || 'Own Cases'}`}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#111C2B]/95 backdrop-blur border-b border-slate-200 dark:border-[#223247] px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-[#223247]"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <form onSubmit={handleGlobalSearch} className="relative max-w-xs w-full hidden sm:block">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                ref={searchRef}
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search case, borrower, pin (⌘K)..."
                aria-label="Global case search"
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#223247] bg-slate-50 dark:bg-[#0B131E] text-xs focus:outline-none focus:ring-2 focus:ring-[#0D7A5F]"
              />
            </form>
            <span className="hidden xl:inline-block text-xs px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 font-medium">
              Synthetic Demo · PII Masked
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user?.role === 'EXECUTIVE' && onOpenDemoDrawer && (
              <button
                onClick={onOpenDemoDrawer}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 dark:bg-amber-500/20 dark:text-amber-200 text-xs font-bold"
              >
                <Sparkles className="w-3.5 h-3.5" /> Demo Controls
              </button>
            )}
            <button
              onClick={toggleTheme}
              className="p-2 rounded-xl border border-slate-200 dark:border-[#223247] hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              onClick={logout}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#223247] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>

        <footer className="border-t border-slate-200 dark:border-[#223247] px-6 py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
          Synthetic data / simulated gateway and messaging · RecoverIQ — One case. One trail. Full visibility.
        </footer>
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OfflineProvider } from './context/OfflineContext';
import { ThemeProvider } from './context/ThemeContext';
import { AgentMobileShell } from './components/Layout/AgentMobileShell';
import { DesktopShell } from './components/Layout/DesktopShell';
import { DemoModeDrawer } from './components/Layout/DemoModeDrawer';
import { JudgeTourOverlay } from './components/JudgeTourOverlay';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { BorrowerPortalPage } from './pages/BorrowerPortalPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { AgentWorklistPage } from './pages/agent/AgentWorklistPage';
import { AgentCaseDetailPage } from './pages/agent/AgentCaseDetailPage';
import { AgentCheckinPage } from './pages/agent/AgentCheckinPage';
import { AgentProgressPage } from './pages/agent/AgentProgressPage';
import { AgentRoutePage } from './pages/agent/AgentRoutePage';
import { AllocationPage } from './pages/manager/AllocationPage';
import { AuditTrailPage } from './pages/manager/AuditTrailPage';
import { CasesIntakePage } from './pages/manager/CasesIntakePage';
import { CompliancePage } from './pages/manager/CompliancePage';
import { DashboardPage } from './pages/manager/DashboardPage';
import { ImpactSimulatorPage } from './pages/manager/ImpactSimulatorPage';
import { LeaderboardPage } from './pages/manager/LeaderboardPage';
import { ModelReviewPage } from './pages/manager/ModelReviewPage';
import { NudgesPaymentsPage } from './pages/manager/NudgesPaymentsPage';
import { ScalePage } from './pages/manager/ScalePage';
import { SentimentMapPage } from './pages/manager/SentimentMapPage';
import { SettingsPage } from './pages/manager/SettingsPage';
import { DemoCheckPage } from './pages/manager/DemoCheckPage';

function AppRoutes() {
  const { user, loading, warmingUp } = useAuth();
  const [demoOpen, setDemoOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourStep, setTourStep] = useState(0);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F8FA] dark:bg-[#0B131E] p-6 text-center space-y-2">
        <div className="w-10 h-10 rounded-xl bg-[#0F2942] text-white flex items-center justify-center font-extrabold text-lg animate-pulse">
          R
        </div>
        <div className="text-sm font-bold text-[#0F2942] dark:text-white">
          {warmingUp ? 'Warming up RecoverIQ server...' : 'Loading RecoverIQ...'}
        </div>
        {warmingUp && (
          <div className="text-xs text-slate-500 max-w-xs">
            Waking cold container and verifying SQLite ledger integrity with automatic backoff retry.
          </div>
        )}
      </div>
    );
  }

  const startTour = () => {
    setTourStep(0);
    setTourOpen(true);
  };

  return (
    <>
      <Routes>
        <Route path="/" element={<LandingPage onStartTour={startTour} />} />
        <Route
          path="/login"
          element={
            user ? (
              <Navigate to={user.role === 'AGENT' ? '/agent' : '/dashboard'} replace />
            ) : (
              <LoginPage />
            )
          }
        />
        <Route path="/pay/:token" element={<BorrowerPortalPage />} />
        <Route path="/p/:code" element={<BorrowerPortalPage />} />

        {/* Agent PWA Routes */}
        <Route
          path="/agent"
          element={
            user ? (
              <AgentMobileShell>
                <AgentWorklistPage />
              </AgentMobileShell>
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
        <Route
          path="/agent/route"
          element={
            user ? (
              <AgentMobileShell>
                <AgentRoutePage />
              </AgentMobileShell>
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
        <Route
          path="/agent/cases/:id"
          element={
            user ? (
              <AgentMobileShell>
                <AgentCaseDetailPage />
              </AgentMobileShell>
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
        <Route
          path="/agent/checkins"
          element={
            user ? (
              <AgentMobileShell>
                <AgentCheckinPage />
              </AgentMobileShell>
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
        <Route
          path="/agent/progress"
          element={
            user ? (
              <AgentMobileShell>
                <AgentProgressPage />
              </AgentMobileShell>
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />

        {/* Manager & Executive Desktop Routes */}
        <Route
          path="/cases"
          element={
            user && user.role !== 'AGENT' ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <CasesIntakePage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? '/agent' : '/login'} replace />
            )
          }
        />
        <Route
          path="/cases/:id"
          element={
            user && user.role !== 'AGENT' ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <AgentCaseDetailPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? '/agent' : '/login'} replace />
            )
          }
        />
        <Route
          path="/allocation"
          element={
            user && user.role !== 'AGENT' ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <AllocationPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? '/agent' : '/login'} replace />
            )
          }
        />
        <Route
          path="/sentiment"
          element={
            user && user.role !== 'AGENT' ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <SentimentMapPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? '/agent' : '/login'} replace />
            )
          }
        />
        <Route
          path="/nudges-payments"
          element={
            user && user.role !== 'AGENT' ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <NudgesPaymentsPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? '/agent' : '/login'} replace />
            )
          }
        />
        <Route
          path="/compliance"
          element={
            user && user.role !== 'AGENT' ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <CompliancePage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? '/agent' : '/login'} replace />
            )
          }
        />
        <Route
          path="/audit"
          element={
            user && user.role !== 'AGENT' ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <AuditTrailPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? '/agent' : '/login'} replace />
            )
          }
        />
        <Route
          path="/dashboard"
          element={
            user && user.role !== 'AGENT' ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <DashboardPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? '/agent' : '/login'} replace />
            )
          }
        />
        <Route
          path="/leaderboard"
          element={
            user && user.role !== 'AGENT' ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <LeaderboardPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? '/agent' : '/login'} replace />
            )
          }
        />
        <Route
          path="/model-review"
          element={
            user && (user.role === 'L1_MANAGER' || user.role === 'EXECUTIVE') ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <ModelReviewPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? (user.role === 'AGENT' ? '/agent' : '/dashboard') : '/login'} replace />
            )
          }
        />
        <Route
          path="/simulator"
          element={
            user && (user.role === 'L1_MANAGER' || user.role === 'EXECUTIVE') ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <ImpactSimulatorPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? (user.role === 'AGENT' ? '/agent' : '/dashboard') : '/login'} replace />
            )
          }
        />
        <Route
          path="/scale"
          element={
            user && (user.role === 'L1_MANAGER' || user.role === 'EXECUTIVE') ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <ScalePage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? (user.role === 'AGENT' ? '/agent' : '/dashboard') : '/login'} replace />
            )
          }
        />
        <Route
          path="/settings"
          element={
            user && (user.role === 'L1_MANAGER' || user.role === 'EXECUTIVE') ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <SettingsPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? (user.role === 'AGENT' ? '/agent' : '/dashboard') : '/login'} replace />
            )
          }
        />
        <Route
          path="/demo-check"
          element={
            user && user.role === 'EXECUTIVE' ? (
              <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)} onStartTour={startTour}>
                <DemoCheckPage />
              </DesktopShell>
            ) : (
              <Navigate to={user ? (user.role === 'AGENT' ? '/agent' : '/dashboard') : '/login'} replace />
            )
          }
        />

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <DemoModeDrawer open={demoOpen} onClose={() => setDemoOpen(false)} />
      <JudgeTourOverlay
        open={tourOpen}
        stepIndex={tourStep}
        onStepChange={setTourStep}
        onClose={() => setTourOpen(false)}
      />
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <OfflineProvider>
          <AppRoutes />
        </OfflineProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

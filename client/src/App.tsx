import React, { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OfflineProvider } from './context/OfflineContext';
import { ThemeProvider } from './context/ThemeContext';
import { AgentMobileShell } from './components/Layout/AgentMobileShell';
import { DesktopShell } from './components/Layout/DesktopShell';
import { DemoModeDrawer } from './components/Layout/DemoModeDrawer';
import { LoginPage } from './pages/LoginPage';
import { GatewayCheckoutPage } from './pages/GatewayCheckoutPage';
import { AgentWorklistPage } from './pages/agent/AgentWorklistPage';
import { AgentCaseDetailPage } from './pages/agent/AgentCaseDetailPage';
import { AgentCheckinPage } from './pages/agent/AgentCheckinPage';
import { AgentProgressPage } from './pages/agent/AgentProgressPage';
import { AllocationPage } from './pages/manager/AllocationPage';
import { AuditTrailPage } from './pages/manager/AuditTrailPage';
import { CasesIntakePage } from './pages/manager/CasesIntakePage';
import { CompliancePage } from './pages/manager/CompliancePage';
import { DashboardPage } from './pages/manager/DashboardPage';
import { LeaderboardPage } from './pages/manager/LeaderboardPage';
import { ModelReviewPage } from './pages/manager/ModelReviewPage';
import { NudgesPaymentsPage } from './pages/manager/NudgesPaymentsPage';
import { SentimentMapPage } from './pages/manager/SentimentMapPage';
import { SettingsPage } from './pages/manager/SettingsPage';

function AppRoutes() {
  const { user, loading } = useAuth();
  const [demoOpen, setDemoOpen] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0B131E] text-sm font-semibold text-slate-600">
        Loading RecoverIQ...
      </div>
    );
  }

  return (
    <>
      <Routes>
        <Route path="/login" element={user ? <Navigate to={user.role === 'AGENT' ? '/agent' : '/dashboard'} replace /> : <LoginPage />} />
        <Route path="/pay/:token" element={<GatewayCheckoutPage />} />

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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
              <ModelReviewPage />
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
            <DesktopShell onOpenDemoDrawer={() => setDemoOpen(true)}>
              <SettingsPage />
            </DesktopShell>
          ) : (
            <Navigate to={user ? (user.role === 'AGENT' ? '/agent' : '/dashboard') : '/login'} replace />
          )
        }
      />

      <Route
        path="*"
        element={
          <Navigate
            to={user ? (user.role === 'AGENT' ? '/agent' : '/dashboard') : '/login'}
            replace
          />
        }
      />
    </Routes>
    <DemoModeDrawer open={demoOpen} onClose={() => setDemoOpen(false)} />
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

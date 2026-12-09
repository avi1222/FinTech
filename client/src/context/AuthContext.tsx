import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, getStoredToken, setStoredToken } from '../lib/api';
import { clearAllOfflineData } from '../lib/offlineQueue';
import type { AuthUser } from '../types/index';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  warmingUp: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [warmingUp, setWarmingUp] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function bootSession() {
      const token = getStoredToken();
      if (!token) {
        setLoading(false);
        return;
      }

      // Exponential backoff probe on cold starts (e.g. Render free tier wake-up)
      let delayMs = 800;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (cancelled) return;
        try {
          const res = await apiFetch<{ user: AuthUser }>('/api/auth/me', { skipOfflineBlock: true });
          if (!cancelled) {
            setUser(res.user);
            setWarmingUp(false);
            setLoading(false);
          }
          // Silently refresh token if valid
          apiFetch<{ token: string }>('/api/auth/refresh', {
            method: 'POST',
            skipOfflineBlock: true,
          })
            .then((r) => setStoredToken(r.token))
            .catch(() => undefined);
          return;
        } catch (err) {
          const status = (err as { status?: number }).status;
          if (status === 401 || status === 403) {
            setStoredToken(null);
            if (!cancelled) {
              setUser(null);
              setLoading(false);
            }
            return;
          }
          if (!navigator.onLine) {
            break;
          }
          if (!cancelled) setWarmingUp(true);
          await new Promise((r) => setTimeout(r, delayMs));
          delayMs *= 2;
        }
      }
      if (!cancelled) {
        setWarmingUp(false);
        setLoading(false);
      }
    }

    bootSession();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = async (email: string, password: string): Promise<AuthUser> => {
    const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
      skipOfflineBlock: true,
    });
    setStoredToken(res.token);
    setUser(res.user);
    return res.user;
  };

  const logout = () => {
    setStoredToken(null);
    setUser(null);
    clearAllOfflineData().catch(() => undefined);
  };

  return (
    <AuthContext.Provider value={{ user, loading, warmingUp, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

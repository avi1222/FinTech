import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, isSimulatedOffline, setSimulatedOffline } from '../lib/api';
import {
  enqueueOfflineAction,
  getQueuedActions,
  removeQueuedAction,
  type QueuedAction,
} from '../lib/offlineQueue';

interface OfflineContextValue {
  isOffline: boolean;
  simulatedOffline: boolean;
  toggleSimulatedOffline: () => void;
  setSimOffline: (val: boolean) => void;
  queuedActions: QueuedAction[];
  syncing: boolean;
  lastSyncMessage: string | null;
  queueAction: (action: Omit<QueuedAction, 'idempotencyKey' | 'queuedAt'>) => Promise<QueuedAction>;
  syncNow: () => Promise<{ processed: number; deduplicated: number; failed: number } | null>;
  refreshQueue: () => Promise<void>;
}

const OfflineContext = createContext<OfflineContextValue | null>(null);

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const [browserOffline, setBrowserOffline] = useState(!navigator.onLine);
  const [simOffline, setSimOfflineState] = useState(isSimulatedOffline());
  const [queuedActions, setQueuedActions] = useState<QueuedAction[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);

  const isOffline = browserOffline || simOffline;

  const refreshQueue = useCallback(async () => {
    const items = await getQueuedActions();
    setQueuedActions(items);
  }, []);

  useEffect(() => {
    refreshQueue().catch(() => undefined);
  }, [refreshQueue]);

  const syncNow = useCallback(async () => {
    if (isSimulatedOffline() || !navigator.onLine) return null;
    const items = await getQueuedActions();
    if (items.length === 0) return { processed: 0, deduplicated: 0, failed: 0 };

    setSyncing(true);
    try {
      const res = await apiFetch<{
        processed: number;
        deduplicated: number;
        failed: number;
        results: Array<{ idempotencyKey: string; status: string; detail: string }>;
      }>('/api/sync/replay', {
        method: 'POST',
        body: JSON.stringify({
          items: items.map((i) => ({
            idempotencyKey: i.idempotencyKey,
            caseId: i.caseId,
            actionType: i.actionType,
            payload: i.payload,
            queuedAt: i.queuedAt,
          })),
        }),
      });

      for (const r of res.results) {
        if (r.status === 'PROCESSED' || r.status === 'DEDUPLICATED') {
          await removeQueuedAction(r.idempotencyKey);
        }
      }
      await refreshQueue();
      setLastSyncMessage(
        `Synced ${res.processed} queued action${res.processed === 1 ? '' : 's'}${
          res.deduplicated ? ` (${res.deduplicated} deduplicated)` : ''
        }${res.failed ? ` (${res.failed} blocked/failed)` : ''}`
      );
      return { processed: res.processed, deduplicated: res.deduplicated, failed: res.failed };
    } catch {
      return null;
    } finally {
      setSyncing(false);
    }
  }, [refreshQueue]);

  useEffect(() => {
    const onOnline = () => {
      setBrowserOffline(false);
      syncNow().catch(() => undefined);
    };
    const onOffline = () => setBrowserOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncNow]);

  const setSimOffline = (val: boolean) => {
    setSimulatedOffline(val);
    setSimOfflineState(val);
    if (!val && navigator.onLine) {
      setTimeout(() => {
        syncNow().catch(() => undefined);
      }, 200);
    }
  };

  const toggleSimulatedOffline = () => {
    setSimOffline(!simOffline);
  };

  const queueAction = async (
    action: Omit<QueuedAction, 'idempotencyKey' | 'queuedAt'>
  ): Promise<QueuedAction> => {
    const full: QueuedAction = {
      ...action,
      idempotencyKey: `offline-${crypto.randomUUID()}`,
      queuedAt: new Date().toISOString(),
    };
    await enqueueOfflineAction(full);
    await refreshQueue();
    return full;
  };

  return (
    <OfflineContext.Provider
      value={{
        isOffline,
        simulatedOffline: simOffline,
        toggleSimulatedOffline,
        setSimOffline,
        queuedActions,
        syncing,
        lastSyncMessage,
        queueAction,
        syncNow,
        refreshQueue,
      }}
    >
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline() {
  const ctx = useContext(OfflineContext);
  if (!ctx) throw new Error('useOffline must be used inside OfflineProvider');
  return ctx;
}

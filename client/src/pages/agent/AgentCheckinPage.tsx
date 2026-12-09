import React from 'react';
import { RefreshCw, Trash2, WifiOff, CheckCircle2 } from 'lucide-react';
import { useOffline } from '../../context/OfflineContext';
import { removeQueuedAction } from '../../lib/offlineQueue';
import { formatDateTime } from '../../lib/format';
import { EmptyState } from '../../components/ui/EmptyState';

export function AgentCheckinPage() {
  const {
    isOffline,
    simulatedOffline,
    toggleSimulatedOffline,
    queuedActions,
    syncing,
    syncNow,
    refreshQueue,
    lastSyncMessage,
  } = useOffline();

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-base font-bold text-[#0F2942] dark:text-white">
              Offline Action Queue
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Actions taken offline are stored in IndexedDB with idempotency keys and replay safely once back online.
            </p>
          </div>
          <button
            onClick={toggleSimulatedOffline}
            className={`px-3 py-2 rounded-xl text-xs font-semibold shrink-0 ${
              simulatedOffline
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            {simulatedOffline ? 'Go Back Online' : 'Simulate Offline'}
          </button>
        </div>

        {lastSyncMessage && (
          <div className="mt-3 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{lastSyncMessage}</span>
          </div>
        )}

        {!isOffline && queuedActions.length > 0 && (
          <button
            onClick={() => syncNow()}
            disabled={syncing}
            className="mt-3 w-full py-2.5 rounded-xl bg-[#0D7A5F] text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing queued actions...' : `Sync ${queuedActions.length} Queued Actions`}</span>
          </button>
        )}
      </div>

      {queuedActions.length === 0 ? (
        <EmptyState
          title="Offline queue is empty"
          description="Toggle 'Simulate Offline' above, then log a call, GPS check-in, or promise on any case to test offline-first sync."
        />
      ) : (
        <div className="space-y-2.5">
          {queuedActions.map((item) => (
            <div
              key={item.idempotencyKey}
              className="bg-white dark:bg-[#111C2B] border border-slate-200 dark:border-[#223247] rounded-xl p-3.5 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="text-xs font-bold text-[#0F2942] dark:text-white">
                    {item.actionType.replace('_', ' ')} · {item.borrowerName}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1 truncate">
                  Key: {item.idempotencyKey}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Queued: {formatDateTime(item.queuedAt)}
                </div>
              </div>
              <button
                onClick={async () => {
                  await removeQueuedAction(item.idempotencyKey);
                  await refreshQueue();
                }}
                className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                title="Discard queued item"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

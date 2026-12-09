import { openDB, type IDBPDatabase } from 'idb';
import type { MaskedCase } from '../types/index.js';

export interface QueuedAction {
  idempotencyKey: string;
  caseId: string;
  borrowerName: string;
  actionType: 'CALL_LOG' | 'VISIT_CHECKIN' | 'DISPUTE' | 'PROMISE';
  payload: Record<string, unknown>;
  queuedAt: string;
}

const DB_NAME = 'recoveriq-offline-db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase> | null = null;

function getOfflineDb() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('worklist')) {
          db.createObjectStore('worklist', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('caseDetails')) {
          db.createObjectStore('caseDetails', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('actionQueue')) {
          db.createObjectStore('actionQueue', { keyPath: 'idempotencyKey' });
        }
      },
    });
  }
  return dbPromise;
}

export async function cacheWorklistCases(cases: MaskedCase[]): Promise<void> {
  const db = await getOfflineDb();
  const tx = db.transaction('worklist', 'readwrite');
  for (const c of cases) {
    await tx.store.put(c);
  }
  await tx.done;
}

export async function getCachedWorklistCases(): Promise<MaskedCase[]> {
  const db = await getOfflineDb();
  const all = (await db.getAll('worklist')) as MaskedCase[];
  return all.sort((a, b) => b.riskScore - a.riskScore);
}

export async function cacheCaseDetail(id: string, detail: unknown): Promise<void> {
  const db = await getOfflineDb();
  await db.put('caseDetails', { id, detail, cachedAt: new Date().toISOString() });
}

export async function getCachedCaseDetail(id: string): Promise<unknown | null> {
  const db = await getOfflineDb();
  const rec = (await db.get('caseDetails', id)) as { detail: unknown } | undefined;
  return rec ? rec.detail : null;
}

export async function enqueueOfflineAction(action: QueuedAction): Promise<void> {
  const db = await getOfflineDb();
  await db.put('actionQueue', action);
}

export async function getQueuedActions(): Promise<QueuedAction[]> {
  const db = await getOfflineDb();
  const list = (await db.getAll('actionQueue')) as QueuedAction[];
  return list.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
}

export async function removeQueuedAction(idempotencyKey: string): Promise<void> {
  const db = await getOfflineDb();
  await db.delete('actionQueue', idempotencyKey);
}

export async function clearAllOfflineData(): Promise<void> {
  const db = await getOfflineDb();
  await db.clear('worklist');
  await db.clear('caseDetails');
  await db.clear('actionQueue');
}

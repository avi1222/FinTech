export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

const TOKEN_STORAGE_KEY = 'recoveriq_token';
const SIM_OFFLINE_KEY = 'recoveriq_simulate_offline';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
  else localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export function isSimulatedOffline(): boolean {
  return localStorage.getItem(SIM_OFFLINE_KEY) === 'true';
}

export function setSimulatedOffline(val: boolean): void {
  localStorage.setItem(SIM_OFFLINE_KEY, val ? 'true' : 'false');
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { idempotencyKey?: string; skipOfflineBlock?: boolean } = {}
): Promise<T> {
  if (!options.skipOfflineBlock && (isSimulatedOffline() || !navigator.onLine)) {
    throw new ApiError(0, 'Network offline (simulated or disconnected)', { offline: true });
  }

  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.idempotencyKey) {
    headers.set('X-Idempotency-Key', options.idempotencyKey);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.error || data.message || `Request failed (${res.status})`),
      data
    );
  }

  return data as T;
}

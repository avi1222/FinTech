import type { Response } from 'express';

interface SseClient {
  id: string;
  res: Response;
  userId: string;
  role: string;
}

const clients = new Map<string, SseClient>();

export function registerSseClient(client: SseClient): void {
  clients.set(client.id, client);
}

export function unregisterSseClient(id: string): void {
  clients.delete(id);
}

export function broadcastEvent(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients.values()) {
    try {
      client.res.write(payload);
    } catch {
      clients.delete(client.id);
    }
  }
}

export function getSseClientCount(): number {
  return clients.size;
}

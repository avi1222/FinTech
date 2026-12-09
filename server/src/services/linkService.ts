import crypto from 'crypto';
import type Database from 'better-sqlite3';
import type { Request } from 'express';
import { config } from '../config.js';

export function resolvePublicBaseUrl(req?: Request): string {
  if (config.publicBaseUrl) return config.publicBaseUrl;
  if (req) {
    const host = req.get('x-forwarded-host') || req.get('host');
    if (host) {
      const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
      return `${proto}://${host}`;
    }
  }
  return config.clientOrigin;
}

export function generateShortCode(): string {
  return crypto.randomBytes(5).toString('base64url').slice(0, 8);
}

export function createShortLink(
  db: Database.Database,
  params: { paymentToken: string; caseId: string; expiresDays?: number }
): string {
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + (params.expiresDays ?? 7) * 86400_000
  ).toISOString();
  const code = generateShortCode();
  db.prepare(
    `INSERT INTO short_links (code, payment_token, case_id, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(code, params.paymentToken, params.caseId, expiresAt, now.toISOString());
  return code;
}

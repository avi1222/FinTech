import crypto from 'crypto';
import { config } from '../config.js';

function getKeyBuffer(): Buffer {
  const hex = config.encryptionKeyHex.padEnd(64, '0').slice(0, 64);
  return Buffer.from(hex, 'hex');
}

/**
 * Field-level AES-256-GCM encryption for PII stored at rest in SQLite.
 */
export function encryptField(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptField(payload: string): string {
  if (!payload || !payload.includes(':')) return payload;
  const parts = payload.split(':');
  if (parts.length !== 3) return payload;
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(dataB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKeyBuffer(), iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Deterministic HMAC-SHA256 hash used for UNIQUE account_no deduplication without exposing plaintext.
 */
export function hashAccountNo(accountNo: string): string {
  return crypto
    .createHmac('sha256', getKeyBuffer())
    .update(accountNo.trim().toUpperCase())
    .digest('hex');
}

export function maskPhone(last4: string): string {
  return `XXXXXX${last4.slice(-4).padStart(4, 'X')}`;
}

export function maskAccountNo(last4: string): string {
  return `XXXX-XXXX-${last4.slice(-4).padStart(4, 'X')}`;
}

export function maskAddress(city: string, state: string, pincode: string): string {
  return `***, ${city}, ${state} - ${pincode}`;
}

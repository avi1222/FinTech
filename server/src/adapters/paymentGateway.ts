import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';

export interface CreateOrderInput {
  caseId: string;
  amount: number;
  borrowerName: string;
  accountLast4: string;
}

export interface GatewayOrder {
  orderId: string;
  token: string;
  amount: number;
  expiresAt: string;
}

export interface SignedWebhookEnvelope {
  eventId: string;
  eventType: 'payment.captured' | 'payment.failed';
  rawBody: string;
  signature: string;
}

export interface PaymentGatewayAdapter {
  readonly providerName: string;
  createOrder(input: CreateOrderInput): GatewayOrder;
  verifyToken(token: string): { orderId: string; caseId: string; amount: number; exp: number } | null;
  signWebhookPayload(payload: Record<string, unknown>): SignedWebhookEnvelope;
  verifyWebhookSignature(rawBody: string, signature: string): boolean;
}

/**
 * Built-in Razorpay-style mock gateway adapter using real HMAC-SHA256 signatures
 * and expiring signed checkout tokens so zero paid API keys are needed.
 */
export class MockRazorpayGateway implements PaymentGatewayAdapter {
  readonly providerName = 'MockRazorpay-HMAC';

  createOrder(input: CreateOrderInput): GatewayOrder {
    const orderId = `order_${uuidv4().replace(/-/g, '').slice(0, 14)}`;
    const exp = Date.now() + 7 * 24 * 3600_000;
    const data = Buffer.from(
      JSON.stringify({
        orderId,
        caseId: input.caseId,
        amount: input.amount,
        exp,
      })
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', config.paymentLinkSecret)
      .update(data)
      .digest('base64url');
    return {
      orderId,
      token: `${data}.${sig}`,
      amount: input.amount,
      expiresAt: new Date(exp).toISOString(),
    };
  }

  verifyToken(token: string): { orderId: string; caseId: string; amount: number; exp: number } | null {
    if (!token || !token.includes('.')) return null;
    const [data, sig] = token.split('.');
    if (!data || !sig) return null;
    const expectedSig = crypto
      .createHmac('sha256', config.paymentLinkSecret)
      .update(data)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    try {
      const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
      if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  signWebhookPayload(payload: Record<string, unknown>): SignedWebhookEnvelope {
    const eventId = String(payload.event_id || `evt_${uuidv4().replace(/-/g, '').slice(0, 14)}`);
    const fullPayload = { ...payload, event_id: eventId };
    const rawBody = JSON.stringify(fullPayload);
    const signature = crypto
      .createHmac('sha256', config.gatewayWebhookSecret)
      .update(rawBody)
      .digest('hex');

    return {
      eventId,
      eventType: (payload.event as 'payment.captured' | 'payment.failed') || 'payment.captured',
      rawBody,
      signature,
    };
  }

  verifyWebhookSignature(rawBody: string, signature: string): boolean {
    if (!rawBody || !signature) return false;
    const expected = crypto
      .createHmac('sha256', config.gatewayWebhookSecret)
      .update(rawBody)
      .digest('hex');
    const actualBuf = Buffer.from(signature.trim());
    const expectedBuf = Buffer.from(expected);
    if (actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  }
}

export const paymentGateway: PaymentGatewayAdapter = new MockRazorpayGateway();

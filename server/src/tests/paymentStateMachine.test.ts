import { describe, expect, it } from 'vitest';
import { paymentGateway } from '../adapters/paymentGateway.js';
import { canTransitionCaseStatus } from '../services/paymentStateMachine.js';

describe('Payment State Machine & Gateway Signatures', () => {
  it('blocks transition to PAID from user action without verified webhook', () => {
    const res = canTransitionCaseStatus('PAYMENT_PENDING', 'PAID', {
      source: 'USER_ACTION',
      hmacVerified: false,
    });
    expect(res.valid).toBe(false);
    expect(res.reason).toContain('verified HMAC-signed gateway webhook');
  });

  it('blocks transition to PAID when webhook signature is unverified', () => {
    const res = canTransitionCaseStatus('PAYMENT_PENDING', 'PAID', {
      source: 'VERIFIED_WEBHOOK',
      hmacVerified: false,
    });
    expect(res.valid).toBe(false);
  });

  it('allows OVERDUE -> PAYMENT_PENDING -> PAID only via verified webhook', () => {
    expect(
      canTransitionCaseStatus('OVERDUE', 'PAYMENT_PENDING', { source: 'USER_ACTION' }).valid
    ).toBe(true);
    expect(
      canTransitionCaseStatus('PAYMENT_PENDING', 'PAID', {
        source: 'VERIFIED_WEBHOOK',
        hmacVerified: true,
      }).valid
    ).toBe(true);
  });

  it('treats PAID as terminal closed state', () => {
    expect(canTransitionCaseStatus('PAID', 'OVERDUE', { source: 'USER_ACTION' }).valid).toBe(
      false
    );
  });

  it('signs and verifies gateway webhook HMAC-SHA256 payloads and rejects tampering', () => {
    const env = paymentGateway.signWebhookPayload({
      event: 'payment.captured',
      order_id: 'order_123',
      case_id: 'case-0001',
      amount: 12000,
    });
    expect(paymentGateway.verifyWebhookSignature(env.rawBody, env.signature)).toBe(true);
    expect(paymentGateway.verifyWebhookSignature(env.rawBody + ' ', env.signature)).toBe(false);
    expect(paymentGateway.verifyWebhookSignature(env.rawBody, 'bad-sig')).toBe(false);
  });
});

/**
 * Unit tests for validation schemas
 */

import { PaymentWebhookRequestSchema, InvoiceSchema, PaymentEventSchema, QueuedEventSchema } from '../validation';

describe('PaymentWebhookRequestSchema', () => {
  it('should validate a valid payment webhook request', () => {
    const validRequest = {
      event_id: 'evt_123',
      type: 'payment_received' as const,
      invoice_id: '550e8400-e29b-41d4-a716-446655440000',
      amount_cents: 1000,
    };

    const result = PaymentWebhookRequestSchema.safeParse(validRequest);
    expect(result.success).toBe(true);
  });

  it('should reject invalid event type', () => {
    const invalidRequest = {
      event_id: 'evt_123',
      type: 'invalid_type',
      invoice_id: '550e8400-e29b-41d4-a716-446655440000',
      amount_cents: 1000,
    };

    const result = PaymentWebhookRequestSchema.safeParse(invalidRequest);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain('Invalid event type');
    }
  });

  it('should reject non-positive amount', () => {
    const invalidRequest = {
      event_id: 'evt_123',
      type: 'payment_received' as const,
      invoice_id: '550e8400-e29b-41d4-a716-446655440000',
      amount_cents: -100,
    };

    const result = PaymentWebhookRequestSchema.safeParse(invalidRequest);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain('Amount must be a positive integer');
    }
  });

  it('should reject invalid UUID for invoice_id', () => {
    const invalidRequest = {
      event_id: 'evt_123',
      type: 'payment_received' as const,
      invoice_id: 'invalid-uuid',
      amount_cents: 1000,
    };

    const result = PaymentWebhookRequestSchema.safeParse(invalidRequest);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain('Invoice ID must be a valid UUID');
    }
  });

  it('should reject missing required fields', () => {
    const invalidRequest = {
      event_id: 'evt_123',
      // Missing type, invoice_id, amount_cents
    };

    const result = PaymentWebhookRequestSchema.safeParse(invalidRequest);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.length).toBeGreaterThan(0);
    }
  });
});

describe('InvoiceSchema', () => {
  it('should validate a valid invoice', () => {
    const validInvoice = {
      amount_cents: 5000,
      status: 'sent' as const,
    };

    const result = InvoiceSchema.safeParse(validInvoice);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBe('sent');
    }
  });

  it('should use default status when not provided', () => {
    const invoice = {
      amount_cents: 5000,
    };

    const result = InvoiceSchema.safeParse(invoice);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBe('sent');
    }
  });
});

describe('QueuedEventSchema', () => {
  it('should validate a valid queued event', () => {
    const validEvent = {
      event_type: 'payment_webhook',
      payload: { event_id: 'evt_123', type: 'payment_received' },
    };

    const result = QueuedEventSchema.safeParse(validEvent);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBe('pending');
      expect(result.data.attempts).toBe(0);
      expect(result.data.max_attempts).toBe(3);
    }
  });
});

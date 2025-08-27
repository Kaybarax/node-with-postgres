/**
 * Zod schemas for request validation
 */

import { z } from 'zod';

// Payment webhook request validation schema
export const PaymentWebhookRequestSchema = z.object({
  event_id: z.preprocess(
    val => (typeof val === 'string' ? val.trim() : val),
    z.string().min(1, 'Event ID is required'),
  ),
  type: z.enum(['payment_received', 'payment_refunded'], {
    message: 'Invalid event type. Must be payment_received or payment_refunded',
  }),
  invoice_id: z.string().uuid('Invoice ID must be a valid UUID'),
  // Custom validation to ensure a single consistent error message for all non-positive / non-integer values
  amount_cents: z.number().superRefine((val, ctx) => {
    if (!Number.isInteger(val) || val <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Amount must be a positive integer',
      });
    }
  }),
});

// Invoice creation/update validation schema
export const InvoiceSchema = z.object({
  id: z.string().uuid().optional(),
  amount_cents: z.number().int().positive('Amount must be a positive integer'),
  status: z.enum(['sent', 'partially_paid', 'paid']).default('sent'),
  created_at: z.date().optional(),
  updated_at: z.date().optional(),
});

// Payment event validation schema
export const PaymentEventSchema = z.object({
  id: z.string().uuid().optional(),
  event_id: z.string().min(1, 'Event ID is required'),
  type: z.enum(['payment_received', 'payment_refunded']),
  invoice_id: z.string().uuid('Invoice ID must be a valid UUID'),
  amount_cents: z.number().int().positive('Amount must be a positive integer'),
  processed_at: z.date().optional(),
  created_at: z.date().optional(),
});

// Queued event validation schema
export const QueuedEventSchema = z.object({
  id: z.string().uuid().optional(),
  event_type: z.string().min(1, 'Event type is required'),
  payload: z.object({}).passthrough(),
  status: z.enum(['pending', 'processing', 'completed', 'failed']).default('pending'),
  attempts: z.number().int().min(0).default(0),
  max_attempts: z.number().int().positive().default(3),
  next_retry_at: z.date().optional(),
  error_message: z.string().optional(),
  created_at: z.date().optional(),
  updated_at: z.date().optional(),
});

// Type inference from schemas
export type PaymentWebhookRequest = z.infer<typeof PaymentWebhookRequestSchema>;
export type InvoiceData = z.infer<typeof InvoiceSchema>;
export type PaymentEventData = z.infer<typeof PaymentEventSchema>;
export type QueuedEventData = z.infer<typeof QueuedEventSchema>;

/**
 * Core data model interfaces for the payment webhook system
 */

export interface Invoice {
  id: string;
  amount_cents: number;
  status: 'sent' | 'partially_paid' | 'paid';
  created_at: Date;
  updated_at: Date;
}

export interface PaymentEvent {
  id: string;
  event_id: string;
  type: 'payment_received' | 'payment_refunded';
  invoice_id: string;
  amount_cents: number;
  processed_at: Date;
  created_at: Date;
}

export interface QueuedEvent {
  id: string;
  event_type: string;
  payload: object;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  attempts: number;
  max_attempts: number;
  next_retry_at?: Date;
  error_message?: string;
  created_at: Date;
  updated_at: Date;
}

export type InvoiceStatus = Invoice['status'];
export type PaymentEventType = PaymentEvent['type'];
export type QueuedEventStatus = QueuedEvent['status'];

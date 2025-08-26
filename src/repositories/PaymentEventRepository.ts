import { PoolClient } from 'pg';
import { db } from '../database/connection';
import { PaymentEvent, PaymentEventType } from '../types/models';
import { ConflictError, DatabaseError } from '../types/errors';
import { logger } from '../utils/logger';

export interface PaymentEventData {
  event_id: string;
  type: PaymentEventType;
  invoice_id: string;
  amount_cents: number;
}

export interface PaymentEventRepository {
  create(event: PaymentEventData): Promise<PaymentEvent>;
  findByInvoiceId(invoiceId: string): Promise<PaymentEvent[]>;
  sumAmountsByInvoiceId(invoiceId: string): Promise<number>;
  createInTransaction(client: PoolClient, event: PaymentEventData): Promise<PaymentEvent>;
  sumAmountsByInvoiceIdInTransaction(client: PoolClient, invoiceId: string): Promise<number>;
}

export class PostgresPaymentEventRepository implements PaymentEventRepository {
  /**
   * Create a new payment event with idempotency check
   */
  async create(eventData: PaymentEventData): Promise<PaymentEvent> {
    try {
      const query = `
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
        RETURNING id, event_id, type, invoice_id, amount_cents, processed_at, created_at
      `;
      
      const result = await db.query(query, [
        eventData.event_id,
        eventData.type,
        eventData.invoice_id,
        eventData.amount_cents
      ]);

      const row = result.rows[0];
      const paymentEvent: PaymentEvent = {
        id: row.id,
        event_id: row.event_id,
        type: row.type,
        invoice_id: row.invoice_id,
        amount_cents: row.amount_cents,
        processed_at: new Date(row.processed_at),
        created_at: new Date(row.created_at)
      };

      logger.info('Payment event created', {
        eventId: paymentEvent.event_id,
        invoiceId: paymentEvent.invoice_id,
        type: paymentEvent.type,
        amount: paymentEvent.amount_cents
      });

      return paymentEvent;
    } catch (error) {
      // Check for unique constraint violation (duplicate event_id)
      if ((error as any).code === '23505' && (error as any).constraint === 'payment_events_event_id_key') {
        logger.warn('Duplicate payment event detected', {
          eventId: eventData.event_id,
          invoiceId: eventData.invoice_id
        });
        throw new ConflictError(`Payment event already exists: ${eventData.event_id}`, {
          eventId: eventData.event_id
        });
      }

      logger.error('Failed to create payment event', {
        eventId: eventData.event_id,
        invoiceId: eventData.invoice_id,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to create payment event: ${(error as Error).message}`, {
        eventId: eventData.event_id
      });
    }
  }

  /**
   * Create a payment event within a transaction
   */
  async createInTransaction(client: PoolClient, eventData: PaymentEventData): Promise<PaymentEvent> {
    try {
      const query = `
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
        RETURNING id, event_id, type, invoice_id, amount_cents, processed_at, created_at
      `;
      
      const result = await client.query(query, [
        eventData.event_id,
        eventData.type,
        eventData.invoice_id,
        eventData.amount_cents
      ]);

      const row = result.rows[0];
      const paymentEvent: PaymentEvent = {
        id: row.id,
        event_id: row.event_id,
        type: row.type,
        invoice_id: row.invoice_id,
        amount_cents: row.amount_cents,
        processed_at: new Date(row.processed_at),
        created_at: new Date(row.created_at)
      };

      logger.debug('Payment event created in transaction', {
        eventId: paymentEvent.event_id,
        invoiceId: paymentEvent.invoice_id,
        type: paymentEvent.type
      });

      return paymentEvent;
    } catch (error) {
      // Check for unique constraint violation (duplicate event_id)
      if ((error as any).code === '23505' && (error as any).constraint === 'payment_events_event_id_key') {
        logger.warn('Duplicate payment event detected in transaction', {
          eventId: eventData.event_id,
          invoiceId: eventData.invoice_id
        });
        throw new ConflictError(`Payment event already exists: ${eventData.event_id}`, {
          eventId: eventData.event_id
        });
      }

      logger.error('Failed to create payment event in transaction', {
        eventId: eventData.event_id,
        invoiceId: eventData.invoice_id,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to create payment event: ${(error as Error).message}`, {
        eventId: eventData.event_id
      });
    }
  }

  /**
   * Find all payment events for a specific invoice
   */
  async findByInvoiceId(invoiceId: string): Promise<PaymentEvent[]> {
    try {
      const query = `
        SELECT id, event_id, type, invoice_id, amount_cents, processed_at, created_at
        FROM payment_events
        WHERE invoice_id = $1
        ORDER BY created_at ASC
      `;
      
      const result = await db.query(query, [invoiceId]);
      
      const paymentEvents: PaymentEvent[] = result.rows.map((row: any) => ({
        id: row.id,
        event_id: row.event_id,
        type: row.type,
        invoice_id: row.invoice_id,
        amount_cents: row.amount_cents,
        processed_at: new Date(row.processed_at),
        created_at: new Date(row.created_at)
      }));

      logger.debug('Payment events found for invoice', {
        invoiceId,
        eventCount: paymentEvents.length
      });

      return paymentEvents;
    } catch (error) {
      logger.error('Failed to find payment events by invoice ID', {
        invoiceId,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to find payment events: ${(error as Error).message}`, {
        invoiceId
      });
    }
  }

  /**
   * Calculate the sum of payment amounts for a specific invoice
   * Considers payment_received as positive and payment_refunded as negative
   */
  async sumAmountsByInvoiceId(invoiceId: string): Promise<number> {
    try {
      const query = `
        SELECT 
          COALESCE(
            SUM(
              CASE 
                WHEN type = 'payment_received' THEN amount_cents
                WHEN type = 'payment_refunded' THEN -amount_cents
                ELSE 0
              END
            ), 
            0
          ) as total_amount
        FROM payment_events
        WHERE invoice_id = $1
      `;
      
      const result = await db.query(query, [invoiceId]);
      const totalAmount = parseInt(result.rows[0].total_amount, 10);

      logger.debug('Payment amounts summed for invoice', {
        invoiceId,
        totalAmount
      });

      return totalAmount;
    } catch (error) {
      logger.error('Failed to sum payment amounts by invoice ID', {
        invoiceId,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to sum payment amounts: ${(error as Error).message}`, {
        invoiceId
      });
    }
  }

  /**
   * Calculate the sum of payment amounts within a transaction
   */
  async sumAmountsByInvoiceIdInTransaction(client: PoolClient, invoiceId: string): Promise<number> {
    try {
      const query = `
        SELECT 
          COALESCE(
            SUM(
              CASE 
                WHEN type = 'payment_received' THEN amount_cents
                WHEN type = 'payment_refunded' THEN -amount_cents
                ELSE 0
              END
            ), 
            0
          ) as total_amount
        FROM payment_events
        WHERE invoice_id = $1
      `;
      
      const result = await client.query(query, [invoiceId]);
      const totalAmount = parseInt(result.rows[0].total_amount, 10);

      logger.debug('Payment amounts summed for invoice in transaction', {
        invoiceId,
        totalAmount
      });

      return totalAmount;
    } catch (error) {
      logger.error('Failed to sum payment amounts by invoice ID in transaction', {
        invoiceId,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to sum payment amounts: ${(error as Error).message}`, {
        invoiceId
      });
    }
  }
}
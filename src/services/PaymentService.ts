import { PoolClient } from 'pg';
import { db } from '../database/connection';
import { Invoice, InvoiceStatus, PaymentEvent } from '../types/models';
import { PaymentWebhookRequest } from '../types/validation';
import { PaymentEventRepository, PaymentEventData } from '../repositories/PaymentEventRepository';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import { NotFoundError, DatabaseError } from '../types/errors';
import { logger } from '../utils/logger';

export interface PaymentService {
  processPaymentEvent(event: PaymentWebhookRequest): Promise<void>;
  calculateInvoiceStatus(invoiceId: string): Promise<InvoiceStatus>;
}

export class DefaultPaymentService implements PaymentService {
  constructor(
    private paymentEventRepository: PaymentEventRepository,
    private invoiceRepository: InvoiceRepository
  ) {}

  /**
   * Process a payment event and update invoice status atomically
   * Requirements: 2.1, 2.2, 2.3, 2.4
   */
  async processPaymentEvent(event: PaymentWebhookRequest): Promise<void> {
    const client = await db.getClient();
    
    try {
      await client.query('BEGIN');
      
      logger.info('Processing payment event', {
        eventId: event.event_id,
        invoiceId: event.invoice_id,
        type: event.type,
        amount: event.amount_cents
      });

      // Verify invoice exists
      const invoice = await this.invoiceRepository.findById(event.invoice_id);
      if (!invoice) {
        throw new NotFoundError(`Invoice not found: ${event.invoice_id}`, {
          invoiceId: event.invoice_id
        });
      }

      // Create payment event record
      const paymentEventData: PaymentEventData = {
        event_id: event.event_id,
        type: event.type,
        invoice_id: event.invoice_id,
        amount_cents: event.amount_cents
      };

      // Use transaction-aware repository methods
      const paymentEvent = await this.paymentEventRepository.createInTransaction(client, paymentEventData);
      
      // Calculate new invoice status based on total payments
      const newStatus = await this.calculateInvoiceStatusInTransaction(client, event.invoice_id, invoice.amount_cents);
      
      // Update invoice status if it has changed
      if (newStatus !== invoice.status) {
        await this.invoiceRepository.updateStatusInTransaction(client, event.invoice_id, newStatus);
        
        logger.info('Invoice status updated', {
          invoiceId: event.invoice_id,
          previousStatus: invoice.status,
          newStatus,
          eventId: event.event_id
        });
      }

      await client.query('COMMIT');
      
      logger.info('Payment event processed successfully', {
        eventId: event.event_id,
        invoiceId: event.invoice_id,
        finalStatus: newStatus
      });
      
    } catch (error) {
      await client.query('ROLLBACK');
      
      logger.error('Failed to process payment event', {
        eventId: event.event_id,
        invoiceId: event.invoice_id,
        error: (error as Error).message
      });
      
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Calculate invoice status based on payment sum vs invoice amount
   * Requirements: 2.1, 2.2, 2.3, 2.4
   */
  async calculateInvoiceStatus(invoiceId: string): Promise<InvoiceStatus> {
    try {
      // Get invoice to check amount
      const invoice = await this.invoiceRepository.findById(invoiceId);
      if (!invoice) {
        throw new NotFoundError(`Invoice not found: ${invoiceId}`, {
          invoiceId
        });
      }

      // Calculate total payments (received - refunded)
      const totalPayments = await this.paymentEventRepository.sumAmountsByInvoiceId(invoiceId);
      
      return this.determineStatusFromPayments(totalPayments, invoice.amount_cents);
    } catch (error) {
      logger.error('Failed to calculate invoice status', {
        invoiceId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  /**
   * Calculate invoice status within a transaction
   */
  private async calculateInvoiceStatusInTransaction(
    client: PoolClient, 
    invoiceId: string, 
    invoiceAmount: number
  ): Promise<InvoiceStatus> {
    try {
      // Calculate total payments within transaction
      const totalPayments = await this.paymentEventRepository.sumAmountsByInvoiceIdInTransaction(client, invoiceId);
      
      return this.determineStatusFromPayments(totalPayments, invoiceAmount);
    } catch (error) {
      logger.error('Failed to calculate invoice status in transaction', {
        invoiceId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  /**
   * Determine invoice status based on payment amounts
   * Requirements: 2.1, 2.2, 2.3, 2.4
   */
  private determineStatusFromPayments(totalPayments: number, invoiceAmount: number): InvoiceStatus {
    if (totalPayments <= 0) {
      // No payments or net refunds
      return 'sent';
    } else if (totalPayments < invoiceAmount) {
      // Partial payment
      return 'partially_paid';
    } else {
      // Full payment or overpayment
      return 'paid';
    }
  }
}
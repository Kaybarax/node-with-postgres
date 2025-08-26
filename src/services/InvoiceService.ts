import { PoolClient } from 'pg';
import { db } from '../database/connection';
import { Invoice, InvoiceStatus } from '../types/models';
import { InvoiceRepository } from '../repositories/InvoiceRepository';
import { NotFoundError, DatabaseError } from '../types/errors';
import { logger } from '../utils/logger';

export interface InvoiceService {
  updateInvoiceStatus(invoiceId: string, status: InvoiceStatus): Promise<void>;
  getInvoice(invoiceId: string): Promise<Invoice>;
}

export class DefaultInvoiceService implements InvoiceService {
  constructor(private invoiceRepository: InvoiceRepository) {}

  /**
   * Update invoice status with transaction management
   * Requirements: 2.5
   */
  async updateInvoiceStatus(invoiceId: string, status: InvoiceStatus): Promise<void> {
    try {
      await db.transaction(async (client: PoolClient) => {
        // Verify invoice exists before updating
        const invoice = await this.invoiceRepository.findById(invoiceId);
        if (!invoice) {
          throw new NotFoundError(`Invoice not found: ${invoiceId}`, {
            invoiceId
          });
        }

        // Only update if status is different
        if (invoice.status !== status) {
          await this.invoiceRepository.updateStatusInTransaction(client, invoiceId, status);
          
          logger.info('Invoice status updated', {
            invoiceId,
            previousStatus: invoice.status,
            newStatus: status
          });
        } else {
          logger.debug('Invoice status unchanged', {
            invoiceId,
            status
          });
        }
      });
    } catch (error) {
      logger.error('Failed to update invoice status', {
        invoiceId,
        status,
        error: (error as Error).message
      });
      throw error;
    }
  }

  /**
   * Get invoice by ID
   * Requirements: 2.5
   */
  async getInvoice(invoiceId: string): Promise<Invoice> {
    try {
      const invoice = await this.invoiceRepository.findById(invoiceId);
      
      if (!invoice) {
        throw new NotFoundError(`Invoice not found: ${invoiceId}`, {
          invoiceId
        });
      }

      logger.debug('Invoice retrieved', {
        invoiceId,
        status: invoice.status,
        amount: invoice.amount_cents
      });

      return invoice;
    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      
      logger.error('Failed to get invoice', {
        invoiceId,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to get invoice: ${(error as Error).message}`, {
        invoiceId
      });
    }
  }

  /**
   * Update invoice status within an existing transaction
   * This method is useful when called from other services that manage their own transactions
   */
  async updateInvoiceStatusInTransaction(
    client: PoolClient, 
    invoiceId: string, 
    status: InvoiceStatus
  ): Promise<void> {
    try {
      await this.invoiceRepository.updateStatusInTransaction(client, invoiceId, status);
      
      logger.debug('Invoice status updated in transaction', {
        invoiceId,
        status
      });
    } catch (error) {
      logger.error('Failed to update invoice status in transaction', {
        invoiceId,
        status,
        error: (error as Error).message
      });
      throw error;
    }
  }
}
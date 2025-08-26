import { PoolClient } from 'pg';
import { db } from '../database/connection';
import { Invoice, InvoiceStatus } from '../types/models';
import { NotFoundError, DatabaseError } from '../types/errors';
import { logger } from '../utils/logger';

export interface InvoiceRepository {
  findById(id: string): Promise<Invoice | null>;
  updateStatus(id: string, status: InvoiceStatus): Promise<void>;
  updateStatusInTransaction(client: PoolClient, id: string, status: InvoiceStatus): Promise<void>;
}

export class PostgresInvoiceRepository implements InvoiceRepository {
  /**
   * Find an invoice by its ID
   */
  async findById(id: string): Promise<Invoice | null> {
    try {
      const query = `
        SELECT id, amount_cents, status, created_at, updated_at
        FROM invoices
        WHERE id = $1
      `;
      
      const result = await db.query(query, [id]);
      
      if (result.rows.length === 0) {
        logger.debug('Invoice not found', { invoiceId: id });
        return null;
      }

      const row = result.rows[0];
      const invoice: Invoice = {
        id: row.id,
        amount_cents: row.amount_cents,
        status: row.status,
        created_at: new Date(row.created_at),
        updated_at: new Date(row.updated_at)
      };

      logger.debug('Invoice found', { invoiceId: id, status: invoice.status });
      return invoice;
    } catch (error) {
      logger.error('Failed to find invoice by ID', {
        invoiceId: id,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to find invoice: ${(error as Error).message}`, {
        invoiceId: id
      });
    }
  }

  /**
   * Update the status of an invoice
   */
  async updateStatus(id: string, status: InvoiceStatus): Promise<void> {
    try {
      const query = `
        UPDATE invoices
        SET status = $1, updated_at = NOW()
        WHERE id = $2
      `;
      
      const result = await db.query(query, [status, id]);
      
      if (result.rowCount === 0) {
        logger.warn('Attempted to update non-existent invoice', { invoiceId: id, status });
        throw new NotFoundError(`Invoice not found: ${id}`, { invoiceId: id });
      }

      logger.info('Invoice status updated', { invoiceId: id, status });
    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      
      logger.error('Failed to update invoice status', {
        invoiceId: id,
        status,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to update invoice status: ${(error as Error).message}`, {
        invoiceId: id,
        status
      });
    }
  }

  /**
   * Update invoice status within a transaction
   */
  async updateStatusInTransaction(client: PoolClient, id: string, status: InvoiceStatus): Promise<void> {
    try {
      const query = `
        UPDATE invoices
        SET status = $1, updated_at = NOW()
        WHERE id = $2
      `;
      
      const result = await client.query(query, [status, id]);
      
      if (result.rowCount === 0) {
        logger.warn('Attempted to update non-existent invoice in transaction', { invoiceId: id, status });
        throw new NotFoundError(`Invoice not found: ${id}`, { invoiceId: id });
      }

      logger.debug('Invoice status updated in transaction', { invoiceId: id, status });
    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error;
      }
      
      logger.error('Failed to update invoice status in transaction', {
        invoiceId: id,
        status,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to update invoice status: ${(error as Error).message}`, {
        invoiceId: id,
        status
      });
    }
  }
}
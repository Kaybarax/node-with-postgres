import { PostgresInvoiceRepository } from '../InvoiceRepository';
import { db } from '../../database/connection';
import { NotFoundError, DatabaseError } from '../../types/errors';
import { Invoice, InvoiceStatus } from '../../types/models';

// Mock the database connection
jest.mock('../../database/connection');
jest.mock('../../utils/logger');

const mockDb = db as jest.Mocked<typeof db>;

describe('PostgresInvoiceRepository', () => {
  let repository: PostgresInvoiceRepository;

  beforeEach(() => {
    repository = new PostgresInvoiceRepository();
    jest.clearAllMocks();
  });

  describe('findById', () => {
    it('should return an invoice when found', async () => {
      const mockInvoiceRow = {
        id: '123e4567-e89b-12d3-a456-426614174000',
        amount_cents: 10000,
        status: 'sent',
        created_at: '2023-01-01T00:00:00Z',
        updated_at: '2023-01-01T00:00:00Z'
      };

      mockDb.query.mockResolvedValue({
        rows: [mockInvoiceRow],
        rowCount: 1
      });

      const result = await repository.findById(mockInvoiceRow.id);

      expect(result).toEqual({
        id: mockInvoiceRow.id,
        amount_cents: 10000,
        status: 'sent',
        created_at: new Date('2023-01-01T00:00:00Z'),
        updated_at: new Date('2023-01-01T00:00:00Z')
      });

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('SELECT id, amount_cents, status, created_at, updated_at'),
        [mockInvoiceRow.id]
      );
    });

    it('should return null when invoice not found', async () => {
      mockDb.query.mockResolvedValue({
        rows: [],
        rowCount: 0
      });

      const result = await repository.findById('non-existent-id');

      expect(result).toBeNull();
    });

    it('should throw DatabaseError when query fails', async () => {
      const error = new Error('Connection failed');
      mockDb.query.mockRejectedValue(error);

      await expect(repository.findById('test-id')).rejects.toThrow(DatabaseError);
      await expect(repository.findById('test-id')).rejects.toThrow('Failed to find invoice');
    });
  });

  describe('updateStatus', () => {
    it('should update invoice status successfully', async () => {
      mockDb.query.mockResolvedValue({
        rowCount: 1
      });

      await repository.updateStatus('test-id', 'paid');

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE invoices'),
        ['paid', 'test-id']
      );
    });

    it('should throw NotFoundError when invoice does not exist', async () => {
      mockDb.query.mockResolvedValue({
        rowCount: 0
      });

      await expect(repository.updateStatus('non-existent-id', 'paid')).rejects.toThrow(NotFoundError);
      await expect(repository.updateStatus('non-existent-id', 'paid')).rejects.toThrow('Invoice not found');
    });

    it('should throw DatabaseError when update fails', async () => {
      const error = new Error('Connection failed');
      mockDb.query.mockRejectedValue(error);

      await expect(repository.updateStatus('test-id', 'paid')).rejects.toThrow(DatabaseError);
      await expect(repository.updateStatus('test-id', 'paid')).rejects.toThrow('Failed to update invoice status');
    });

    it('should handle all valid invoice statuses', async () => {
      const statuses: InvoiceStatus[] = ['sent', 'partially_paid', 'paid'];
      
      mockDb.query.mockResolvedValue({
        rowCount: 1
      });

      for (const status of statuses) {
        await repository.updateStatus('test-id', status);
        expect(mockDb.query).toHaveBeenCalledWith(
          expect.stringContaining('UPDATE invoices'),
          [status, 'test-id']
        );
      }
    });
  });

  describe('updateStatusInTransaction', () => {
    let mockClient: any;

    beforeEach(() => {
      mockClient = {
        query: jest.fn()
      };
    });

    it('should update invoice status within transaction successfully', async () => {
      mockClient.query.mockResolvedValue({
        rowCount: 1
      });

      await repository.updateStatusInTransaction(mockClient, 'test-id', 'paid');

      expect(mockClient.query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE invoices'),
        ['paid', 'test-id']
      );
    });

    it('should throw NotFoundError when invoice does not exist in transaction', async () => {
      mockClient.query.mockResolvedValue({
        rowCount: 0
      });

      await expect(
        repository.updateStatusInTransaction(mockClient, 'non-existent-id', 'paid')
      ).rejects.toThrow(NotFoundError);
    });

    it('should throw DatabaseError when transaction update fails', async () => {
      const error = new Error('Transaction failed');
      mockClient.query.mockRejectedValue(error);

      await expect(
        repository.updateStatusInTransaction(mockClient, 'test-id', 'paid')
      ).rejects.toThrow(DatabaseError);
    });
  });
});
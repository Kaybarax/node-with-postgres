import { DefaultInvoiceService } from '../InvoiceService';
import { InvoiceRepository } from '../../repositories/InvoiceRepository';
import { Invoice, InvoiceStatus } from '../../types/models';
import { NotFoundError, DatabaseError } from '../../types/errors';
import { db } from '../../database/connection';

// Mock the database connection
jest.mock('../../database/connection');
jest.mock('../../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn()
  },
  contextLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn()
  }
}));

describe('InvoiceService', () => {
  let invoiceService: DefaultInvoiceService;
  let mockInvoiceRepository: jest.Mocked<InvoiceRepository>;
  let mockClient: any;

  beforeEach(() => {
    // Create mock repository
    mockInvoiceRepository = {
      findById: jest.fn(),
      updateStatus: jest.fn(),
      updateStatusInTransaction: jest.fn()
    };

    // Create mock database client
    mockClient = {
      query: jest.fn(),
      release: jest.fn()
    };

    // Mock the transaction method
    (db.transaction as jest.Mock).mockImplementation(async (callback) => {
      return await callback(mockClient);
    });

    invoiceService = new DefaultInvoiceService(mockInvoiceRepository);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('updateInvoiceStatus', () => {
    const mockInvoice: Invoice = {
      id: 'invoice-123',
      amount_cents: 10000,
      status: 'sent',
      created_at: new Date(),
      updated_at: new Date()
    };

    it('should update invoice status when status is different', async () => {
      // Setup mocks
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);
      mockInvoiceRepository.updateStatusInTransaction.mockResolvedValue();

      // Execute
      await invoiceService.updateInvoiceStatus('invoice-123', 'partially_paid');

      // Verify
      expect(db.transaction).toHaveBeenCalled();
      expect(mockInvoiceRepository.findById).toHaveBeenCalledWith('invoice-123');
      expect(mockInvoiceRepository.updateStatusInTransaction).toHaveBeenCalledWith(
        mockClient,
        'invoice-123',
        'partially_paid'
      );
    });

    it('should not update invoice status when status is the same', async () => {
      // Setup mocks
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);

      // Execute
      await invoiceService.updateInvoiceStatus('invoice-123', 'sent');

      // Verify
      expect(db.transaction).toHaveBeenCalled();
      expect(mockInvoiceRepository.findById).toHaveBeenCalledWith('invoice-123');
      expect(mockInvoiceRepository.updateStatusInTransaction).not.toHaveBeenCalled();
    });

    it('should throw NotFoundError for non-existent invoice', async () => {
      // Setup mocks
      mockInvoiceRepository.findById.mockResolvedValue(null);

      // Execute and verify
      await expect(invoiceService.updateInvoiceStatus('invoice-123', 'paid'))
        .rejects.toThrow(NotFoundError);

      expect(mockInvoiceRepository.updateStatusInTransaction).not.toHaveBeenCalled();
    });

    it('should handle repository errors', async () => {
      // Setup mocks
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);
      mockInvoiceRepository.updateStatusInTransaction.mockRejectedValue(
        new DatabaseError('Database connection failed', {})
      );

      // Execute and verify
      await expect(invoiceService.updateInvoiceStatus('invoice-123', 'paid'))
        .rejects.toThrow(DatabaseError);
    });

    it('should handle transaction errors', async () => {
      // Setup mocks
      (db.transaction as jest.Mock).mockRejectedValue(new Error('Transaction failed'));

      // Execute and verify
      await expect(invoiceService.updateInvoiceStatus('invoice-123', 'paid'))
        .rejects.toThrow('Transaction failed');
    });
  });

  describe('getInvoice', () => {
    const mockInvoice: Invoice = {
      id: 'invoice-123',
      amount_cents: 10000,
      status: 'sent',
      created_at: new Date(),
      updated_at: new Date()
    };

    it('should return invoice when found', async () => {
      // Setup mocks
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);

      // Execute
      const result = await invoiceService.getInvoice('invoice-123');

      // Verify
      expect(result).toEqual(mockInvoice);
      expect(mockInvoiceRepository.findById).toHaveBeenCalledWith('invoice-123');
    });

    it('should throw NotFoundError when invoice not found', async () => {
      // Setup mocks
      mockInvoiceRepository.findById.mockResolvedValue(null);

      // Execute and verify
      await expect(invoiceService.getInvoice('invoice-123'))
        .rejects.toThrow(NotFoundError);
    });

    it('should handle repository errors', async () => {
      // Setup mocks
      mockInvoiceRepository.findById.mockRejectedValue(new Error('Database error'));

      // Execute and verify
      await expect(invoiceService.getInvoice('invoice-123'))
        .rejects.toThrow(DatabaseError);
    });

    it('should re-throw NotFoundError from repository', async () => {
      // Setup mocks
      const notFoundError = new NotFoundError('Invoice not found', { invoiceId: 'invoice-123' });
      mockInvoiceRepository.findById.mockRejectedValue(notFoundError);

      // Execute and verify
      await expect(invoiceService.getInvoice('invoice-123'))
        .rejects.toThrow(NotFoundError);
    });
  });

  describe('updateInvoiceStatusInTransaction', () => {
    it('should update invoice status within transaction', async () => {
      // Setup mocks
      mockInvoiceRepository.updateStatusInTransaction.mockResolvedValue();

      // Execute
      await invoiceService.updateInvoiceStatusInTransaction(mockClient, 'invoice-123', 'paid');

      // Verify
      expect(mockInvoiceRepository.updateStatusInTransaction).toHaveBeenCalledWith(
        mockClient,
        'invoice-123',
        'paid'
      );
    });

    it('should handle repository errors in transaction', async () => {
      // Setup mocks
      mockInvoiceRepository.updateStatusInTransaction.mockRejectedValue(
        new DatabaseError('Update failed', {})
      );

      // Execute and verify
      await expect(
        invoiceService.updateInvoiceStatusInTransaction(mockClient, 'invoice-123', 'paid')
      ).rejects.toThrow(DatabaseError);
    });
  });
});
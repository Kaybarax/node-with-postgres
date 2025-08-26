import { PostgresPaymentEventRepository, PaymentEventData } from '../PaymentEventRepository';
import { db } from '../../database/connection';
import { ConflictError, DatabaseError } from '../../types/errors';
import { PaymentEvent } from '../../types/models';

// Mock the database connection
jest.mock('../../database/connection');
jest.mock('../../utils/logger');

const mockDb = db as jest.Mocked<typeof db>;

describe('PostgresPaymentEventRepository', () => {
  let repository: PostgresPaymentEventRepository;

  beforeEach(() => {
    repository = new PostgresPaymentEventRepository();
    jest.clearAllMocks();
  });

  describe('create', () => {
    const mockEventData: PaymentEventData = {
      event_id: 'evt_123',
      type: 'payment_received',
      invoice_id: '123e4567-e89b-12d3-a456-426614174000',
      amount_cents: 5000
    };

    it('should create a payment event successfully', async () => {
      const mockEventRow = {
        id: '456e7890-e89b-12d3-a456-426614174001',
        event_id: 'evt_123',
        type: 'payment_received',
        invoice_id: '123e4567-e89b-12d3-a456-426614174000',
        amount_cents: 5000,
        processed_at: '2023-01-01T00:00:00Z',
        created_at: '2023-01-01T00:00:00Z'
      };

      mockDb.query.mockResolvedValue({
        rows: [mockEventRow],
        rowCount: 1
      });

      const result = await repository.create(mockEventData);

      expect(result).toEqual({
        id: mockEventRow.id,
        event_id: mockEventRow.event_id,
        type: mockEventRow.type,
        invoice_id: mockEventRow.invoice_id,
        amount_cents: mockEventRow.amount_cents,
        processed_at: new Date('2023-01-01T00:00:00Z'),
        created_at: new Date('2023-01-01T00:00:00Z')
      });

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO payment_events'),
        [mockEventData.event_id, mockEventData.type, mockEventData.invoice_id, mockEventData.amount_cents]
      );
    });

    it('should throw ConflictError for duplicate event_id', async () => {
      const duplicateError = {
        code: '23505',
        constraint: 'payment_events_event_id_key',
        message: 'duplicate key value violates unique constraint'
      };
      mockDb.query.mockRejectedValue(duplicateError);

      await expect(repository.create(mockEventData)).rejects.toThrow(ConflictError);
      await expect(repository.create(mockEventData)).rejects.toThrow('Payment event already exists');
    });

    it('should throw DatabaseError for other database errors', async () => {
      const error = new Error('Connection failed');
      mockDb.query.mockRejectedValue(error);

      await expect(repository.create(mockEventData)).rejects.toThrow(DatabaseError);
      await expect(repository.create(mockEventData)).rejects.toThrow('Failed to create payment event');
    });
  });

  describe('createInTransaction', () => {
    let mockClient: any;
    const mockEventData: PaymentEventData = {
      event_id: 'evt_123',
      type: 'payment_received',
      invoice_id: '123e4567-e89b-12d3-a456-426614174000',
      amount_cents: 5000
    };

    beforeEach(() => {
      mockClient = {
        query: jest.fn()
      };
    });

    it('should create a payment event in transaction successfully', async () => {
      const mockEventRow = {
        id: '456e7890-e89b-12d3-a456-426614174001',
        event_id: 'evt_123',
        type: 'payment_received',
        invoice_id: '123e4567-e89b-12d3-a456-426614174000',
        amount_cents: 5000,
        processed_at: '2023-01-01T00:00:00Z',
        created_at: '2023-01-01T00:00:00Z'
      };

      mockClient.query.mockResolvedValue({
        rows: [mockEventRow],
        rowCount: 1
      });

      const result = await repository.createInTransaction(mockClient, mockEventData);

      expect(result.event_id).toBe(mockEventData.event_id);
      expect(mockClient.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO payment_events'),
        [mockEventData.event_id, mockEventData.type, mockEventData.invoice_id, mockEventData.amount_cents]
      );
    });

    it('should throw ConflictError for duplicate event_id in transaction', async () => {
      const duplicateError = {
        code: '23505',
        constraint: 'payment_events_event_id_key',
        message: 'duplicate key value violates unique constraint'
      };
      mockClient.query.mockRejectedValue(duplicateError);

      await expect(repository.createInTransaction(mockClient, mockEventData)).rejects.toThrow(ConflictError);
    });
  });

  describe('findByInvoiceId', () => {
    it('should return payment events for an invoice', async () => {
      const invoiceId = '123e4567-e89b-12d3-a456-426614174000';
      const mockEvents = [
        {
          id: '456e7890-e89b-12d3-a456-426614174001',
          event_id: 'evt_123',
          type: 'payment_received',
          invoice_id: invoiceId,
          amount_cents: 5000,
          processed_at: '2023-01-01T00:00:00Z',
          created_at: '2023-01-01T00:00:00Z'
        },
        {
          id: '456e7890-e89b-12d3-a456-426614174002',
          event_id: 'evt_124',
          type: 'payment_refunded',
          invoice_id: invoiceId,
          amount_cents: 1000,
          processed_at: '2023-01-01T01:00:00Z',
          created_at: '2023-01-01T01:00:00Z'
        }
      ];

      mockDb.query.mockResolvedValue({
        rows: mockEvents,
        rowCount: 2
      });

      const result = await repository.findByInvoiceId(invoiceId);

      expect(result).toHaveLength(2);
      expect(result[0]?.event_id).toBe('evt_123');
      expect(result[1]?.event_id).toBe('evt_124');
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('SELECT id, event_id, type, invoice_id, amount_cents, processed_at, created_at'),
        [invoiceId]
      );
    });

    it('should return empty array when no events found', async () => {
      mockDb.query.mockResolvedValue({
        rows: [],
        rowCount: 0
      });

      const result = await repository.findByInvoiceId('non-existent-id');

      expect(result).toEqual([]);
    });

    it('should throw DatabaseError when query fails', async () => {
      const error = new Error('Connection failed');
      mockDb.query.mockRejectedValue(error);

      await expect(repository.findByInvoiceId('test-id')).rejects.toThrow(DatabaseError);
    });
  });

  describe('sumAmountsByInvoiceId', () => {
    it('should calculate sum correctly with mixed payment types', async () => {
      const invoiceId = '123e4567-e89b-12d3-a456-426614174000';
      
      mockDb.query.mockResolvedValue({
        rows: [{ total_amount: '4000' }], // 5000 received - 1000 refunded
        rowCount: 1
      });

      const result = await repository.sumAmountsByInvoiceId(invoiceId);

      expect(result).toBe(4000);
      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('SUM'),
        [invoiceId]
      );
    });

    it('should return 0 when no payments exist', async () => {
      mockDb.query.mockResolvedValue({
        rows: [{ total_amount: '0' }],
        rowCount: 1
      });

      const result = await repository.sumAmountsByInvoiceId('no-payments-id');

      expect(result).toBe(0);
    });

    it('should handle only payment_received events', async () => {
      mockDb.query.mockResolvedValue({
        rows: [{ total_amount: '10000' }],
        rowCount: 1
      });

      const result = await repository.sumAmountsByInvoiceId('payments-only-id');

      expect(result).toBe(10000);
    });

    it('should handle only payment_refunded events', async () => {
      mockDb.query.mockResolvedValue({
        rows: [{ total_amount: '-2000' }],
        rowCount: 1
      });

      const result = await repository.sumAmountsByInvoiceId('refunds-only-id');

      expect(result).toBe(-2000);
    });

    it('should throw DatabaseError when query fails', async () => {
      const error = new Error('Connection failed');
      mockDb.query.mockRejectedValue(error);

      await expect(repository.sumAmountsByInvoiceId('test-id')).rejects.toThrow(DatabaseError);
    });
  });

  describe('sumAmountsByInvoiceIdInTransaction', () => {
    let mockClient: any;

    beforeEach(() => {
      mockClient = {
        query: jest.fn()
      };
    });

    it('should calculate sum correctly in transaction', async () => {
      const invoiceId = '123e4567-e89b-12d3-a456-426614174000';
      
      mockClient.query.mockResolvedValue({
        rows: [{ total_amount: '4000' }],
        rowCount: 1
      });

      const result = await repository.sumAmountsByInvoiceIdInTransaction(mockClient, invoiceId);

      expect(result).toBe(4000);
      expect(mockClient.query).toHaveBeenCalledWith(
        expect.stringContaining('SUM'),
        [invoiceId]
      );
    });

    it('should throw DatabaseError when transaction query fails', async () => {
      const error = new Error('Transaction failed');
      mockClient.query.mockRejectedValue(error);

      await expect(
        repository.sumAmountsByInvoiceIdInTransaction(mockClient, 'test-id')
      ).rejects.toThrow(DatabaseError);
    });
  });
});
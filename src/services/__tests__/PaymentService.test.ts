import { DefaultPaymentService } from '../PaymentService';
import { PaymentEventRepository, PaymentEventData } from '../../repositories/PaymentEventRepository';
import { InvoiceRepository } from '../../repositories/InvoiceRepository';
import { Invoice, PaymentEvent, InvoiceStatus } from '../../types/models';
import { PaymentWebhookRequest } from '../../types/validation';
import { NotFoundError } from '../../types/errors';
import { db } from '../../database/connection';

// Mock the database connection
jest.mock('../../database/connection');
jest.mock('../../utils/logger');

describe('PaymentService', () => {
  let paymentService: DefaultPaymentService;
  let mockPaymentEventRepository: jest.Mocked<PaymentEventRepository>;
  let mockInvoiceRepository: jest.Mocked<InvoiceRepository>;
  let mockClient: any;

  beforeEach(() => {
    // Create mock repositories
    mockPaymentEventRepository = {
      create: jest.fn(),
      findByInvoiceId: jest.fn(),
      sumAmountsByInvoiceId: jest.fn(),
      createInTransaction: jest.fn(),
      sumAmountsByInvoiceIdInTransaction: jest.fn()
    } as any;

    mockInvoiceRepository = {
      findById: jest.fn(),
      updateStatus: jest.fn(),
      updateStatusInTransaction: jest.fn()
    } as any;

    // Create mock database client
    mockClient = {
      query: jest.fn(),
      release: jest.fn()
    };

    (db.getClient as jest.Mock).mockResolvedValue(mockClient);

    paymentService = new DefaultPaymentService(
      mockPaymentEventRepository,
      mockInvoiceRepository
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('processPaymentEvent', () => {
    const mockInvoice: Invoice = {
      id: 'invoice-123',
      amount_cents: 10000,
      status: 'sent',
      created_at: new Date(),
      updated_at: new Date()
    };

    const mockPaymentEvent: PaymentWebhookRequest = {
      event_id: 'event-123',
      type: 'payment_received',
      invoice_id: 'invoice-123',
      amount_cents: 5000
    };

    it('should process payment event and update invoice status to partially_paid', async () => {
      // Setup mocks
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);
      mockPaymentEventRepository.createInTransaction.mockResolvedValue({
        id: 'payment-123',
        event_id: 'event-123',
        type: 'payment_received',
        invoice_id: 'invoice-123',
        amount_cents: 5000,
        processed_at: new Date(),
        created_at: new Date()
      });
      mockPaymentEventRepository.sumAmountsByInvoiceIdInTransaction.mockResolvedValue(5000);
      mockClient.query.mockResolvedValue({});

      // Execute
      await paymentService.processPaymentEvent(mockPaymentEvent);

      // Verify transaction management
      expect(mockClient.query).toHaveBeenCalledWith('BEGIN');
      expect(mockClient.query).toHaveBeenCalledWith('COMMIT');
      expect(mockClient.release).toHaveBeenCalled();

      // Verify invoice lookup
      expect(mockInvoiceRepository.findById).toHaveBeenCalledWith('invoice-123');

      // Verify payment event creation
      expect(mockPaymentEventRepository.createInTransaction).toHaveBeenCalledWith(
        mockClient,
        {
          event_id: 'event-123',
          type: 'payment_received',
          invoice_id: 'invoice-123',
          amount_cents: 5000
        }
      );

      // Verify status calculation and update
      expect(mockPaymentEventRepository.sumAmountsByInvoiceIdInTransaction).toHaveBeenCalledWith(
        mockClient,
        'invoice-123'
      );
      expect(mockInvoiceRepository.updateStatusInTransaction).toHaveBeenCalledWith(
        mockClient,
        'invoice-123',
        'partially_paid'
      );
    });

    it('should process payment event and update invoice status to paid', async () => {
      // Setup mocks for full payment
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);
      mockPaymentEventRepository.createInTransaction.mockResolvedValue({
        id: 'payment-123',
        event_id: 'event-123',
        type: 'payment_received',
        invoice_id: 'invoice-123',
        amount_cents: 10000,
        processed_at: new Date(),
        created_at: new Date()
      });
      mockPaymentEventRepository.sumAmountsByInvoiceIdInTransaction.mockResolvedValue(10000);
      mockClient.query.mockResolvedValue({});

      const fullPaymentEvent: PaymentWebhookRequest = {
        ...mockPaymentEvent,
        amount_cents: 10000
      };

      // Execute
      await paymentService.processPaymentEvent(fullPaymentEvent);

      // Verify status update to paid
      expect(mockInvoiceRepository.updateStatusInTransaction).toHaveBeenCalledWith(
        mockClient,
        'invoice-123',
        'paid'
      );
    });

    it('should not update status if it remains the same', async () => {
      // Setup mocks where status doesn't change
      const paidInvoice = { ...mockInvoice, status: 'paid' as InvoiceStatus };
      mockInvoiceRepository.findById.mockResolvedValue(paidInvoice);
      mockPaymentEventRepository.createInTransaction.mockResolvedValue({
        id: 'payment-123',
        event_id: 'event-123',
        type: 'payment_received',
        invoice_id: 'invoice-123',
        amount_cents: 1000,
        processed_at: new Date(),
        created_at: new Date()
      });
      mockPaymentEventRepository.sumAmountsByInvoiceIdInTransaction.mockResolvedValue(11000);
      mockClient.query.mockResolvedValue({});

      // Execute
      await paymentService.processPaymentEvent(mockPaymentEvent);

      // Verify status update was not called
      expect(mockInvoiceRepository.updateStatusInTransaction).not.toHaveBeenCalled();
    });

    it('should throw NotFoundError for non-existent invoice', async () => {
      // Setup mocks
      mockInvoiceRepository.findById.mockResolvedValue(null);
      mockClient.query.mockResolvedValue({});

      // Execute and verify
      await expect(paymentService.processPaymentEvent(mockPaymentEvent))
        .rejects.toThrow(NotFoundError);

      // Verify rollback was called
      expect(mockClient.query).toHaveBeenCalledWith('BEGIN');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalled();
    });

    it('should rollback transaction on error', async () => {
      // Setup mocks
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);
      mockPaymentEventRepository.createInTransaction.mockRejectedValue(new Error('Database error'));
      mockClient.query.mockResolvedValue({});

      // Execute and verify
      await expect(paymentService.processPaymentEvent(mockPaymentEvent))
        .rejects.toThrow('Database error');

      // Verify rollback was called
      expect(mockClient.query).toHaveBeenCalledWith('BEGIN');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalled();
    });
  });

  describe('calculateInvoiceStatus', () => {
    const mockInvoice: Invoice = {
      id: 'invoice-123',
      amount_cents: 10000,
      status: 'sent',
      created_at: new Date(),
      updated_at: new Date()
    };

    it('should return "sent" for zero payments', async () => {
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);
      mockPaymentEventRepository.sumAmountsByInvoiceId.mockResolvedValue(0);

      const status = await paymentService.calculateInvoiceStatus('invoice-123');

      expect(status).toBe('sent');
      expect(mockInvoiceRepository.findById).toHaveBeenCalledWith('invoice-123');
      expect(mockPaymentEventRepository.sumAmountsByInvoiceId).toHaveBeenCalledWith('invoice-123');
    });

    it('should return "sent" for negative payments (net refunds)', async () => {
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);
      mockPaymentEventRepository.sumAmountsByInvoiceId.mockResolvedValue(-1000);

      const status = await paymentService.calculateInvoiceStatus('invoice-123');

      expect(status).toBe('sent');
    });

    it('should return "partially_paid" for partial payments', async () => {
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);
      mockPaymentEventRepository.sumAmountsByInvoiceId.mockResolvedValue(5000);

      const status = await paymentService.calculateInvoiceStatus('invoice-123');

      expect(status).toBe('partially_paid');
    });

    it('should return "paid" for full payment', async () => {
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);
      mockPaymentEventRepository.sumAmountsByInvoiceId.mockResolvedValue(10000);

      const status = await paymentService.calculateInvoiceStatus('invoice-123');

      expect(status).toBe('paid');
    });

    it('should return "paid" for overpayment', async () => {
      mockInvoiceRepository.findById.mockResolvedValue(mockInvoice);
      mockPaymentEventRepository.sumAmountsByInvoiceId.mockResolvedValue(15000);

      const status = await paymentService.calculateInvoiceStatus('invoice-123');

      expect(status).toBe('paid');
    });

    it('should throw NotFoundError for non-existent invoice', async () => {
      mockInvoiceRepository.findById.mockResolvedValue(null);

      await expect(paymentService.calculateInvoiceStatus('invoice-123'))
        .rejects.toThrow(NotFoundError);
    });
  });
});
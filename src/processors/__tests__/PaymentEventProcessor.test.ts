import { PaymentEventProcessor } from '../PaymentEventProcessor';
import { PaymentService } from '../../services/PaymentService';
import { QueuedEvent } from '../../types/models';
import { PaymentWebhookRequest } from '../../types/validation';
import { ValidationError, ProcessingError } from '../../types/errors';

// Mock the logger
jest.mock('../../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

describe('PaymentEventProcessor', () => {
  let processor: PaymentEventProcessor;
  let mockPaymentService: jest.Mocked<PaymentService>;
  let mockEvent: QueuedEvent;
  let validPayload: PaymentWebhookRequest;

  beforeEach(() => {
    // Create mock payment service
    mockPaymentService = {
      processPaymentEvent: jest.fn(),
      calculateInvoiceStatus: jest.fn(),
    };

    processor = new PaymentEventProcessor(mockPaymentService);

    // Create valid test data
    validPayload = {
      event_id: 'evt_123',
      type: 'payment_received',
      invoice_id: '550e8400-e29b-41d4-a716-446655440000',
      amount_cents: 1000,
    };

    mockEvent = {
      id: 'queue-event-1',
      event_type: 'payment_received',
      payload: validPayload,
      status: 'pending',
      attempts: 0,
      max_attempts: 3,
      created_at: new Date(),
      updated_at: new Date(),
    };
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('canHandle', () => {
    it('should handle payment_received events', () => {
      expect(processor.canHandle('payment_received')).toBe(true);
    });

    it('should handle payment_refunded events', () => {
      expect(processor.canHandle('payment_refunded')).toBe(true);
    });

    it('should not handle other event types', () => {
      expect(processor.canHandle('invoice_created')).toBe(false);
      expect(processor.canHandle('user_registered')).toBe(false);
      expect(processor.canHandle('')).toBe(false);
    });
  });

  describe('getName', () => {
    it('should return correct processor name', () => {
      expect(processor.getName()).toBe('PaymentEventProcessor');
    });
  });

  describe('process', () => {
    it('should process valid payment_received event successfully', async () => {
      mockPaymentService.processPaymentEvent.mockResolvedValue();

      await processor.process(mockEvent);

      expect(mockPaymentService.processPaymentEvent).toHaveBeenCalledWith(validPayload);
      expect(mockPaymentService.processPaymentEvent).toHaveBeenCalledTimes(1);
    });

    it('should process valid payment_refunded event successfully', async () => {
      const refundPayload = { ...validPayload, type: 'payment_refunded' as const };
      const refundEvent = { ...mockEvent, event_type: 'payment_refunded', payload: refundPayload };

      mockPaymentService.processPaymentEvent.mockResolvedValue();

      await processor.process(refundEvent);

      expect(mockPaymentService.processPaymentEvent).toHaveBeenCalledWith(refundPayload);
      expect(mockPaymentService.processPaymentEvent).toHaveBeenCalledTimes(1);
    });

    it('should throw ProcessingError for unsupported event types', async () => {
      const unsupportedEvent = { ...mockEvent, event_type: 'unsupported_event' };

      await expect(processor.process(unsupportedEvent)).rejects.toThrow(ProcessingError);
      await expect(processor.process(unsupportedEvent)).rejects.toThrow(
        'PaymentEventProcessor cannot handle event type: unsupported_event',
      );

      expect(mockPaymentService.processPaymentEvent).not.toHaveBeenCalled();
    });

    it('should throw ValidationError for invalid payload structure', async () => {
      const invalidEvent = {
        ...mockEvent,
        payload: {
          event_id: 'evt_123',
          // Missing required fields
          type: 'payment_received',
        },
      };

      await expect(processor.process(invalidEvent)).rejects.toThrow(ValidationError);
      expect(mockPaymentService.processPaymentEvent).not.toHaveBeenCalled();
    });

    it('should throw ValidationError for invalid event_id', async () => {
      const invalidEvent = {
        ...mockEvent,
        payload: {
          ...validPayload,
          event_id: '', // Empty event_id
        },
      };

      await expect(processor.process(invalidEvent)).rejects.toThrow(ValidationError);
      expect(mockPaymentService.processPaymentEvent).not.toHaveBeenCalled();
    });

    it('should throw ValidationError for invalid invoice_id format', async () => {
      const invalidEvent = {
        ...mockEvent,
        payload: {
          ...validPayload,
          invoice_id: 'not-a-uuid',
        },
      };

      await expect(processor.process(invalidEvent)).rejects.toThrow(ValidationError);
      expect(mockPaymentService.processPaymentEvent).not.toHaveBeenCalled();
    });

    it('should throw ValidationError for invalid amount_cents', async () => {
      const invalidEvent = {
        ...mockEvent,
        payload: {
          ...validPayload,
          amount_cents: -100, // Negative amount
        },
      };

      await expect(processor.process(invalidEvent)).rejects.toThrow(ValidationError);
      expect(mockPaymentService.processPaymentEvent).not.toHaveBeenCalled();
    });

    it('should throw ValidationError for invalid event type', async () => {
      const invalidEvent = {
        ...mockEvent,
        payload: {
          ...validPayload,
          type: 'invalid_type',
        },
      };

      await expect(processor.process(invalidEvent)).rejects.toThrow(ValidationError);
      expect(mockPaymentService.processPaymentEvent).not.toHaveBeenCalled();
    });

    it('should propagate errors from payment service', async () => {
      const serviceError = new Error('Database connection failed');
      mockPaymentService.processPaymentEvent.mockRejectedValue(serviceError);

      await expect(processor.process(mockEvent)).rejects.toThrow('Database connection failed');
      expect(mockPaymentService.processPaymentEvent).toHaveBeenCalledWith(validPayload);
    });

    it('should handle payment service throwing custom errors', async () => {
      const customError = new ProcessingError('Invoice not found', { invoiceId: validPayload.invoice_id });
      mockPaymentService.processPaymentEvent.mockRejectedValue(customError);

      await expect(processor.process(mockEvent)).rejects.toThrow(ProcessingError);
      await expect(processor.process(mockEvent)).rejects.toThrow('Invoice not found');
    });

    it('should process events with different attempt counts', async () => {
      const retriedEvent = { ...mockEvent, attempts: 2 };
      mockPaymentService.processPaymentEvent.mockResolvedValue();

      await processor.process(retriedEvent);

      expect(mockPaymentService.processPaymentEvent).toHaveBeenCalledWith(validPayload);
    });

    it('should handle events with additional payload properties', async () => {
      const extendedPayload = {
        ...validPayload,
        extra_field: 'should be ignored',
      };
      const extendedEvent = { ...mockEvent, payload: extendedPayload };

      mockPaymentService.processPaymentEvent.mockResolvedValue();

      await processor.process(extendedEvent);

      // Should still call with the validated payload (extra fields filtered out by Zod)
      expect(mockPaymentService.processPaymentEvent).toHaveBeenCalledWith(validPayload);
    });
  });
});

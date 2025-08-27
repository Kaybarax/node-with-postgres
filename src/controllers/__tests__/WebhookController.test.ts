/**
 * Unit tests for WebhookController
 */

import { Request, Response } from 'express';
import { DefaultWebhookController } from '../WebhookController';
import { EventQueueService } from '../../services/EventQueueService';
import { InvoiceService } from '../../services/InvoiceService';
import { Invoice } from '../../types/models';
import { NotFoundError, DatabaseError } from '../../types/errors';

// Mock services
const mockEventQueueService: jest.Mocked<EventQueueService> = {
  enqueue: jest.fn(),
  dequeue: jest.fn(),
  markCompleted: jest.fn(),
  markFailed: jest.fn(),
  processWithRetry: jest.fn(),
};

const mockInvoiceService: jest.Mocked<InvoiceService> = {
  getInvoice: jest.fn(),
  updateInvoiceStatus: jest.fn(),
};

// Mock Express objects
const mockRequest = (body: any, headers: any = {}): Partial<Request> => ({
  body,
  headers,
});

const mockResponse = (): Partial<Response> => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

// Mock logger
jest.mock('../../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
  contextLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    businessEvent: jest.fn(),
  },
}));

describe('WebhookController', () => {
  let controller: DefaultWebhookController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new DefaultWebhookController(mockEventQueueService, mockInvoiceService);
  });

  const validWebhookData = {
    event_id: 'evt_123',
    type: 'payment_received' as const,
    invoice_id: '550e8400-e29b-41d4-a716-446655440000',
    amount_cents: 1000,
  };

  const mockInvoice: Invoice = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    amount_cents: 5000,
    status: 'sent',
    created_at: new Date(),
    updated_at: new Date(),
  };

  describe('handlePaymentWebhook', () => {
    it('should successfully process valid webhook and return 202', async () => {
      const req = mockRequest(validWebhookData, { 'x-request-id': 'req_123' });
      const res = mockResponse();

      mockInvoiceService.getInvoice.mockResolvedValue(mockInvoice);
      mockEventQueueService.enqueue.mockResolvedValue('queue_event_123');

      await controller.handlePaymentWebhook(req as Request, res as Response);

      expect(mockInvoiceService.getInvoice).toHaveBeenCalledWith(validWebhookData.invoice_id);
      expect(mockEventQueueService.enqueue).toHaveBeenCalledWith('payment_webhook', validWebhookData);
      expect(res.status).toHaveBeenCalledWith(202);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: 'Payment event queued for processing',
        event_id: validWebhookData.event_id,
        queued_event_id: 'queue_event_123',
      });
    });

    it('should return 404 when invoice does not exist', async () => {
      const req = mockRequest(validWebhookData, { 'x-request-id': 'req_123' });
      const res = mockResponse();

      mockInvoiceService.getInvoice.mockRejectedValue(new NotFoundError('Invoice not found'));

      await controller.handlePaymentWebhook(req as Request, res as Response);

      expect(mockInvoiceService.getInvoice).toHaveBeenCalledWith(validWebhookData.invoice_id);
      expect(mockEventQueueService.enqueue).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'INVOICE_NOT_FOUND',
          message: 'Invoice not found',
        },
        timestamp: expect.any(String),
        request_id: 'req_123',
      });
    });

    it('should handle NotFoundError from invoice service', async () => {
      const req = mockRequest(validWebhookData, { 'x-request-id': 'req_123' });
      const res = mockResponse();

      mockInvoiceService.getInvoice.mockRejectedValue(new NotFoundError('Invoice not found'));

      await controller.handlePaymentWebhook(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'INVOICE_NOT_FOUND',
          message: 'Invoice not found',
        },
        timestamp: expect.any(String),
        request_id: 'req_123',
      });
    });

    it('should handle DatabaseError from services', async () => {
      const req = mockRequest(validWebhookData, { 'x-request-id': 'req_123' });
      const res = mockResponse();

      mockInvoiceService.getInvoice.mockRejectedValue(new DatabaseError('Connection failed'));

      await controller.handlePaymentWebhook(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'DATABASE_ERROR',
          message: 'A database error occurred while processing the request',
        },
        timestamp: expect.any(String),
        request_id: 'req_123',
      });
    });

    it('should handle DatabaseError from event queue service', async () => {
      const req = mockRequest(validWebhookData, { 'x-request-id': 'req_123' });
      const res = mockResponse();

      mockInvoiceService.getInvoice.mockResolvedValue(mockInvoice);
      mockEventQueueService.enqueue.mockRejectedValue(new DatabaseError('Queue connection failed'));

      await controller.handlePaymentWebhook(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'DATABASE_ERROR',
          message: 'A database error occurred while processing the request',
        },
        timestamp: expect.any(String),
        request_id: 'req_123',
      });
    });

    it('should handle unexpected errors', async () => {
      const req = mockRequest(validWebhookData, { 'x-request-id': 'req_123' });
      const res = mockResponse();

      mockInvoiceService.getInvoice.mockRejectedValue(new Error('Unexpected error'));

      await controller.handlePaymentWebhook(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred while processing the webhook',
        },
        timestamp: expect.any(String),
        request_id: 'req_123',
      });
    });

    it('should use "unknown" as request_id when header is missing', async () => {
      const req = mockRequest(validWebhookData, {});
      const res = mockResponse();

      mockInvoiceService.getInvoice.mockRejectedValue(new NotFoundError('Invoice not found'));

      await controller.handlePaymentWebhook(req as Request, res as Response);

      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          request_id: 'unknown',
        }),
      );
    });

    it('should process payment_refunded events', async () => {
      const refundWebhookData = {
        ...validWebhookData,
        type: 'payment_refunded' as const,
      };
      const req = mockRequest(refundWebhookData, { 'x-request-id': 'req_123' });
      const res = mockResponse();

      mockInvoiceService.getInvoice.mockResolvedValue(mockInvoice);
      mockEventQueueService.enqueue.mockResolvedValue('queue_event_123');

      await controller.handlePaymentWebhook(req as Request, res as Response);

      expect(mockEventQueueService.enqueue).toHaveBeenCalledWith('payment_webhook', refundWebhookData);
      expect(res.status).toHaveBeenCalledWith(202);
    });

    it('should handle different invoice statuses', async () => {
      const paidInvoice: Invoice = {
        ...mockInvoice,
        status: 'paid',
      };
      const req = mockRequest(validWebhookData, { 'x-request-id': 'req_123' });
      const res = mockResponse();

      mockInvoiceService.getInvoice.mockResolvedValue(paidInvoice);
      mockEventQueueService.enqueue.mockResolvedValue('queue_event_123');

      await controller.handlePaymentWebhook(req as Request, res as Response);

      expect(mockEventQueueService.enqueue).toHaveBeenCalledWith('payment_webhook', validWebhookData);
      expect(res.status).toHaveBeenCalledWith(202);
    });

    it('should handle large amount values', async () => {
      const largeAmountWebhook = {
        ...validWebhookData,
        amount_cents: 999999999,
      };
      const req = mockRequest(largeAmountWebhook, { 'x-request-id': 'req_123' });
      const res = mockResponse();

      mockInvoiceService.getInvoice.mockResolvedValue(mockInvoice);
      mockEventQueueService.enqueue.mockResolvedValue('queue_event_123');

      await controller.handlePaymentWebhook(req as Request, res as Response);

      expect(mockEventQueueService.enqueue).toHaveBeenCalledWith('payment_webhook', largeAmountWebhook);
      expect(res.status).toHaveBeenCalledWith(202);
    });
  });
});

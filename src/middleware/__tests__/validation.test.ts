/**
 * Unit tests for validation middleware
 */

import { Request, Response, NextFunction } from 'express';
import { validateRequest, validatePaymentWebhook, validateJSON } from '../validation';
import { PaymentWebhookRequestSchema } from '../../types/validation';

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

const mockNext: NextFunction = jest.fn();

describe('Validation Middleware', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('validateRequest', () => {
    const middleware = validateRequest(PaymentWebhookRequestSchema);

    it('should pass validation with valid data', () => {
      const req = mockRequest({
        event_id: 'evt_123',
        type: 'payment_received',
        invoice_id: '550e8400-e29b-41d4-a716-446655440000',
        amount_cents: 1000,
      });
      const res = mockResponse();

      middleware(req as Request, res as Response, mockNext);

      expect(mockNext).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
    });

    it('should reject request with missing event_id', () => {
      const req = mockRequest({
        type: 'payment_received',
        invoice_id: '550e8400-e29b-41d4-a716-446655440000',
        amount_cents: 1000,
      });
      const res = mockResponse();

      middleware(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: expect.arrayContaining([
            expect.objectContaining({
              field: 'event_id',
              message: expect.stringContaining('expected string'),
            }),
          ]),
        },
        timestamp: expect.any(String),
        request_id: 'unknown',
      });
    });

    it('should reject request with invalid event type', () => {
      const req = mockRequest({
        event_id: 'evt_123',
        type: 'invalid_type',
        invoice_id: '550e8400-e29b-41d4-a716-446655440000',
        amount_cents: 1000,
      });
      const res = mockResponse();

      middleware(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: expect.arrayContaining([
            expect.objectContaining({
              field: 'type',
              message: 'Invalid event type. Must be payment_received or payment_refunded',
            }),
          ]),
        },
        timestamp: expect.any(String),
        request_id: 'unknown',
      });
    });

    it('should reject request with invalid UUID for invoice_id', () => {
      const req = mockRequest({
        event_id: 'evt_123',
        type: 'payment_received',
        invoice_id: 'invalid-uuid',
        amount_cents: 1000,
      });
      const res = mockResponse();

      middleware(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: expect.arrayContaining([
            expect.objectContaining({
              field: 'invoice_id',
              message: 'Invoice ID must be a valid UUID',
            }),
          ]),
        },
        timestamp: expect.any(String),
        request_id: 'unknown',
      });
    });

    it('should reject request with non-positive amount_cents', () => {
      const req = mockRequest({
        event_id: 'evt_123',
        type: 'payment_received',
        invoice_id: '550e8400-e29b-41d4-a716-446655440000',
        amount_cents: -100,
      });
      const res = mockResponse();

      middleware(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: expect.arrayContaining([
            expect.objectContaining({
              field: 'amount_cents',
              message: 'Amount must be a positive integer',
            }),
          ]),
        },
        timestamp: expect.any(String),
        request_id: 'unknown',
      });
    });

    it('should reject request with zero amount_cents', () => {
      const req = mockRequest({
        event_id: 'evt_123',
        type: 'payment_received',
        invoice_id: '550e8400-e29b-41d4-a716-446655440000',
        amount_cents: 0,
      });
      const res = mockResponse();

      middleware(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it('should include request_id from headers when available', () => {
      const req = mockRequest(
        {
          type: 'invalid_type',
        },
        { 'x-request-id': 'req_123' },
      );
      const res = mockResponse();

      middleware(req as Request, res as Response, mockNext);

      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          request_id: 'req_123',
        }),
      );
    });

    it('should handle multiple validation errors', () => {
      const req = mockRequest({
        type: 'invalid_type',
        invoice_id: 'invalid-uuid',
        amount_cents: -100,
      });
      const res = mockResponse();

      middleware(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: expect.arrayContaining([
            expect.objectContaining({ field: 'event_id' }),
            expect.objectContaining({ field: 'type' }),
            expect.objectContaining({ field: 'invoice_id' }),
            expect.objectContaining({ field: 'amount_cents' }),
          ]),
        },
        timestamp: expect.any(String),
        request_id: 'unknown',
      });
    });
  });

  describe('validatePaymentWebhook', () => {
    it('should be a function that validates payment webhook requests', () => {
      expect(typeof validatePaymentWebhook).toBe('function');
    });

    it('should pass validation with valid payment webhook data', () => {
      const req = mockRequest({
        event_id: 'evt_123',
        type: 'payment_received',
        invoice_id: '550e8400-e29b-41d4-a716-446655440000',
        amount_cents: 1000,
      });
      const res = mockResponse();

      validatePaymentWebhook(req as Request, res as Response, mockNext);

      expect(mockNext).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    });

    it('should reject invalid payment webhook data', () => {
      const req = mockRequest({
        event_id: '',
        type: 'invalid_type',
        invoice_id: 'invalid-uuid',
        amount_cents: -100,
      });
      const res = mockResponse();

      validatePaymentWebhook(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
    });
  });

  describe('validateJSON', () => {
    it('should pass validation with correct content type and valid JSON body', () => {
      const req = mockRequest({ test: 'data' }, { 'content-type': 'application/json' });
      const res = mockResponse();

      validateJSON(req as Request, res as Response, mockNext);

      expect(mockNext).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    });

    it('should reject request with incorrect content type', () => {
      const req = mockRequest({ test: 'data' }, { 'content-type': 'text/plain' });
      const res = mockResponse();

      validateJSON(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'INVALID_CONTENT_TYPE',
          message: 'Content-Type must be application/json',
        },
        timestamp: expect.any(String),
        request_id: 'unknown',
      });
    });

    it('should reject request with missing content type', () => {
      const req = mockRequest({ test: 'data' }, {});
      const res = mockResponse();

      validateJSON(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it('should reject request with null body', () => {
      const req = mockRequest(null, { 'content-type': 'application/json' });
      const res = mockResponse();

      validateJSON(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'INVALID_JSON',
          message: 'Request body must be valid JSON',
        },
        timestamp: expect.any(String),
        request_id: 'unknown',
      });
    });

    it('should reject request with string body', () => {
      const req = mockRequest('invalid', { 'content-type': 'application/json' });
      const res = mockResponse();

      validateJSON(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it('should reject request with undefined body', () => {
      const req = mockRequest(undefined, { 'content-type': 'application/json' });
      const res = mockResponse();

      validateJSON(req as Request, res as Response, mockNext);

      expect(mockNext).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
    });
  });
});

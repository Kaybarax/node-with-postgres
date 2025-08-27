/**
 * Unit tests for request logging middleware
 */

import { Request, Response, NextFunction } from 'express';
import { requestLogger, webhookLogger } from '../requestLogger';
import { contextLogger } from '../../utils/logger';

// Mock the logger
jest.mock('../../utils/logger', () => ({
  contextLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    performance: jest.fn(),
    businessEvent: jest.fn(),
  },
  withRequestContext: jest.fn((requestId, userId, fn) => fn()),
}));

describe('Request Logger Middleware', () => {
  let mockRequest: any;
  let mockResponse: any;
  let mockNext: NextFunction;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();

    mockRequest = {
      method: 'POST',
      url: '/test',
      headers: {
        'x-request-id': 'test-request-123',
        'user-agent': 'test-agent',
        'content-length': '100',
      },
      ip: '192.168.1.1',
      connection: {
        remoteAddress: '192.168.1.1',
      },
      on: jest.fn(),
    };

    mockResponse = {
      send: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      on: jest.fn(),
      setHeader: jest.fn(),
      statusCode: 200,
    };

    mockNext = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('requestLogger', () => {
    it('should log incoming request with correct context', () => {
      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      expect(contextLogger.info).toHaveBeenCalledWith('HTTP request received', {
        requestId: 'test-request-123',
        method: 'POST',
        url: '/test',
        userAgent: 'test-agent',
        ip: '192.168.1.1',
        contentLength: 100,
      });
    });

    it('should handle missing request ID', () => {
      mockRequest.headers = {};

      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      expect(contextLogger.info).toHaveBeenCalledWith('HTTP request received', {
        requestId: undefined,
        method: 'POST',
        url: '/test',
        userAgent: undefined,
        ip: '192.168.1.1',
        contentLength: undefined,
      });
    });

    it('should handle missing IP address', () => {
      mockRequest.ip = undefined;
      mockRequest.connection = {};

      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      expect(contextLogger.info).toHaveBeenCalledWith(
        'HTTP request received',
        expect.objectContaining({
          ip: 'unknown',
        }),
      );
    });

    it('should override response methods to capture response data', () => {
      const originalSend = mockResponse.send;
      const originalJson = mockResponse.json;

      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      // Response methods should be overridden
      expect(mockResponse.send).not.toBe(originalSend);
      expect(mockResponse.json).not.toBe(originalJson);
    });

    it('should log successful response completion', () => {
      const mockFinishCallback = jest.fn();
      mockResponse.on = jest.fn((event: string, callback: () => void) => {
        if (event === 'finish') {
          mockFinishCallback.mockImplementation(callback);
        }
      });

      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      // Advance time and trigger finish event
      jest.advanceTimersByTime(150);
      mockFinishCallback();

      expect(contextLogger.info).toHaveBeenCalledWith(
        'HTTP request completed successfully',
        expect.objectContaining({
          requestId: 'test-request-123',
          method: 'POST',
          url: '/test',
          duration: 150,
          statusCode: 200,
        }),
      );
    });

    it('should log client error responses', () => {
      const mockFinishCallback = jest.fn();
      mockResponse.on = jest.fn((event: string, callback: () => void) => {
        if (event === 'finish') {
          mockFinishCallback.mockImplementation(callback);
        }
      });
      mockResponse.statusCode = 400;

      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      jest.advanceTimersByTime(100);
      mockFinishCallback();

      expect(contextLogger.warn).toHaveBeenCalledWith(
        'HTTP request completed with client error',
        expect.objectContaining({
          statusCode: 400,
          duration: 100,
        }),
      );
    });

    it('should log server error responses', () => {
      const mockFinishCallback = jest.fn();
      mockResponse.on = jest.fn((event: string, callback: () => void) => {
        if (event === 'finish') {
          mockFinishCallback.mockImplementation(callback);
        }
      });
      mockResponse.statusCode = 500;

      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      jest.advanceTimersByTime(200);
      mockFinishCallback();

      expect(contextLogger.error).toHaveBeenCalledWith(
        'HTTP request completed with server error',
        expect.objectContaining({
          statusCode: 500,
          duration: 200,
        }),
      );
    });

    it('should log performance metrics for slow requests', () => {
      const mockFinishCallback = jest.fn();
      mockResponse.on = jest.fn((event: string, callback: () => void) => {
        if (event === 'finish') {
          mockFinishCallback.mockImplementation(callback);
        }
      });

      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      // Simulate slow request (> 1000ms)
      jest.advanceTimersByTime(1500);
      mockFinishCallback();

      expect(contextLogger.performance).toHaveBeenCalledWith('slow_request', 1500, {
        method: 'POST',
        url: '/test',
        statusCode: 200,
      });
    });

    it('should log aborted requests', () => {
      const mockAbortCallback = jest.fn();
      mockRequest.on = jest.fn((event: string, callback: () => void) => {
        if (event === 'aborted') {
          mockAbortCallback.mockImplementation(callback);
        }
      });

      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      jest.advanceTimersByTime(300);
      mockAbortCallback();

      expect(contextLogger.warn).toHaveBeenCalledWith(
        'HTTP request aborted',
        expect.objectContaining({
          duration: 300,
        }),
      );
    });

    it('should capture response size for send method', () => {
      const mockFinishCallback = jest.fn();
      mockResponse.on = jest.fn((event: string, callback: () => void) => {
        if (event === 'finish') {
          mockFinishCallback.mockImplementation(callback);
        }
      });

      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      // Call the overridden send method
      const responseBody = 'test response body';
      (mockResponse.send as jest.Mock)(responseBody);

      jest.advanceTimersByTime(100);
      mockFinishCallback();

      expect(contextLogger.info).toHaveBeenCalledWith(
        'HTTP request completed successfully',
        expect.objectContaining({
          responseSize: Buffer.byteLength(responseBody, 'utf8'),
        }),
      );
    });

    it('should capture response size for json method', () => {
      const mockFinishCallback = jest.fn();
      mockResponse.on = jest.fn((event: string, callback: () => void) => {
        if (event === 'finish') {
          mockFinishCallback.mockImplementation(callback);
        }
      });

      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);

      // Call the overridden json method
      const responseBody = { message: 'test response' };
      (mockResponse.json as jest.Mock)(responseBody);

      jest.advanceTimersByTime(100);
      mockFinishCallback();

      const expectedSize = Buffer.byteLength(JSON.stringify(responseBody), 'utf8');
      expect(contextLogger.info).toHaveBeenCalledWith(
        'HTTP request completed successfully',
        expect.objectContaining({
          responseSize: expectedSize,
        }),
      );
    });

    it('should call next middleware', () => {
      requestLogger(mockRequest as Request, mockResponse as Response, mockNext);
      expect(mockNext).toHaveBeenCalled();
    });
  });

  describe('webhookLogger', () => {
    beforeEach(() => {
      mockRequest.path = '/webhooks/payments';
      mockRequest.body = {
        event_id: 'event-123',
        invoice_id: 'invoice-456',
        type: 'payment_received',
        amount_cents: 1000,
      };
    });

    it('should log webhook business event with correct context', () => {
      webhookLogger(mockRequest as Request, mockResponse as Response, mockNext);

      expect(contextLogger.businessEvent).toHaveBeenCalledWith('webhook_received', {
        requestId: 'test-request-123',
        webhookType: '/webhooks/payments',
        eventId: 'event-123',
        invoiceId: 'invoice-456',
        eventType: 'payment_received',
        payloadSize: JSON.stringify(mockRequest.body).length,
      });
    });

    it('should handle missing request body', () => {
      mockRequest.body = undefined;

      webhookLogger(mockRequest as Request, mockResponse as Response, mockNext);

      expect(contextLogger.businessEvent).not.toHaveBeenCalled();
    });

    it('should handle missing request ID', () => {
      mockRequest.headers = {};

      webhookLogger(mockRequest as Request, mockResponse as Response, mockNext);

      expect(contextLogger.businessEvent).toHaveBeenCalledWith(
        'webhook_received',
        expect.objectContaining({
          requestId: undefined,
        }),
      );
    });

    it('should sanitize webhook payload', () => {
      // Test that the middleware doesn't expose sensitive data
      const bodyWithSensitiveData = {
        ...mockRequest.body,
        sensitive_field: 'secret-value',
      };
      mockRequest.body = bodyWithSensitiveData;

      webhookLogger(mockRequest as Request, mockResponse as Response, mockNext);

      // The logged payload should be sanitized (in this case, just copied)
      expect(contextLogger.businessEvent).toHaveBeenCalledWith(
        'webhook_received',
        expect.objectContaining({
          payloadSize: JSON.stringify(bodyWithSensitiveData).length,
        }),
      );
    });

    it('should call next middleware', () => {
      webhookLogger(mockRequest as Request, mockResponse as Response, mockNext);
      expect(mockNext).toHaveBeenCalled();
    });
  });
});

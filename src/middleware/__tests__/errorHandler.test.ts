/**
 * Unit tests for error handling middleware
 */

import { Request, Response, NextFunction } from 'express';
import { errorHandler, notFoundHandler } from '../errorHandler';

// Mock Express objects
const mockRequest = (url: string = '/test', method: string = 'GET', headers: any = {}): Partial<Request> => ({
  url,
  method,
  headers,
  connection: { remoteAddress: '127.0.0.1' } as any
});

const mockResponse = (): Partial<Response> => {
  const res: Partial<Response> = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

const mockNext: NextFunction = jest.fn();

// Mock logger
jest.mock('../../utils/logger', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn()
  },
  contextLogger: {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn()
  }
}));

describe('Error Handler Middleware', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = 'test';
  });

  describe('errorHandler', () => {
    it('should handle errors and return 500 status', () => {
      process.env.NODE_ENV = 'development';
      
      const error = new Error('Test error');
      const req = mockRequest('/test', 'POST', { 'x-request-id': 'req_123' });
      const res = mockResponse();

      errorHandler(error, req as Request, res as Response, mockNext);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Test error',
          details: expect.any(String)
        },
        timestamp: expect.any(String),
        request_id: 'req_123'
      });
    });

    it('should use "unknown" request ID when header is missing', () => {
      const error = new Error('Test error');
      const req = mockRequest('/test', 'POST', {});
      const res = mockResponse();

      errorHandler(error, req as Request, res as Response, mockNext);

      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          request_id: 'unknown'
        })
      );
    });

    it('should hide error details in production', () => {
      process.env.NODE_ENV = 'production';
      
      const error = new Error('Sensitive error message');
      const req = mockRequest('/test', 'POST', { 'x-request-id': 'req_123' });
      const res = mockResponse();

      errorHandler(error, req as Request, res as Response, mockNext);

      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An internal server error occurred'
        },
        timestamp: expect.any(String),
        request_id: 'req_123'
      });
    });

    it('should show error details in development', () => {
      process.env.NODE_ENV = 'development';
      
      const error = new Error('Development error');
      const req = mockRequest('/test', 'POST', { 'x-request-id': 'req_123' });
      const res = mockResponse();

      errorHandler(error, req as Request, res as Response, mockNext);

      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Development error',
          details: expect.any(String)
        },
        timestamp: expect.any(String),
        request_id: 'req_123'
      });
    });
  });

  describe('notFoundHandler', () => {
    it('should handle 404 errors for GET requests', () => {
      const req = mockRequest('/unknown', 'GET', { 'x-request-id': 'req_123' });
      const res = mockResponse();

      notFoundHandler(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'NOT_FOUND',
          message: 'Route GET /unknown not found'
        },
        timestamp: expect.any(String),
        request_id: 'req_123'
      });
    });

    it('should handle 404 errors for POST requests', () => {
      const req = mockRequest('/api/unknown', 'POST', { 'x-request-id': 'req_456' });
      const res = mockResponse();

      notFoundHandler(req as Request, res as Response);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({
        error: {
          code: 'NOT_FOUND',
          message: 'Route POST /api/unknown not found'
        },
        timestamp: expect.any(String),
        request_id: 'req_456'
      });
    });

    it('should use "unknown" request ID when header is missing', () => {
      const req = mockRequest('/unknown', 'GET', {});
      const res = mockResponse();

      notFoundHandler(req as Request, res as Response);

      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          request_id: 'unknown'
        })
      );
    });

    it('should handle different HTTP methods', () => {
      const methods = ['PUT', 'DELETE', 'PATCH'];
      
      methods.forEach(method => {
        const req = mockRequest('/test', method, { 'x-request-id': 'req_123' });
        const res = mockResponse();

        notFoundHandler(req as Request, res as Response);

        expect(res.json).toHaveBeenCalledWith(
          expect.objectContaining({
            error: expect.objectContaining({
              message: `Route ${method} /test not found`
            })
          })
        );
      });
    });
  });
});
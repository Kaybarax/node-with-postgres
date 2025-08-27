/**
 * Unit tests for request ID middleware
 */

import { Request, Response, NextFunction } from 'express';
import { requestIdMiddleware } from '../requestId';

// Mock Express objects
const mockRequest = (headers: any = {}): Request =>
  ({
    headers: { ...headers },
  }) as Request;

const mockResponse = (): Partial<Response> => {
  const res: Partial<Response> = {};
  res.setHeader = jest.fn().mockReturnValue(res);
  return res;
};

const mockNext: NextFunction = jest.fn();

describe('Request ID Middleware', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should generate request ID when not provided', () => {
    const req = mockRequest({});
    const res = mockResponse();

    requestIdMiddleware(req, res as Response, mockNext);

    expect(req.headers['x-request-id']).toBeDefined();
    expect(typeof req.headers['x-request-id']).toBe('string');
    expect(req.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(res.setHeader).toHaveBeenCalledWith('x-request-id', req.headers['x-request-id']);
    expect(mockNext).toHaveBeenCalledTimes(1);
  });

  it('should preserve existing request ID', () => {
    const existingRequestId = 'existing-request-123';
    const req = mockRequest({ 'x-request-id': existingRequestId });
    const res = mockResponse();

    requestIdMiddleware(req, res as Response, mockNext);

    expect(req.headers['x-request-id']).toBe(existingRequestId);
    expect(res.setHeader).toHaveBeenCalledWith('x-request-id', existingRequestId);
    expect(mockNext).toHaveBeenCalledTimes(1);
  });

  it('should handle different request ID formats', () => {
    const customRequestId = 'custom-format-abc-123';
    const req = mockRequest({ 'x-request-id': customRequestId });
    const res = mockResponse();

    requestIdMiddleware(req, res as Response, mockNext);

    expect(req.headers['x-request-id']).toBe(customRequestId);
    expect(res.setHeader).toHaveBeenCalledWith('x-request-id', customRequestId);
  });

  it('should generate unique request IDs for multiple requests', () => {
    const req1 = mockRequest({});
    const res1 = mockResponse();
    const req2 = mockRequest({});
    const res2 = mockResponse();

    requestIdMiddleware(req1, res1 as Response, mockNext);
    requestIdMiddleware(req2, res2 as Response, mockNext);

    expect(req1.headers['x-request-id']).toBeDefined();
    expect(req2.headers['x-request-id']).toBeDefined();
    expect(req1.headers['x-request-id']).not.toBe(req2.headers['x-request-id']);
  });

  it('should handle empty string request ID by generating new one', () => {
    const req = mockRequest({ 'x-request-id': '' });
    const res = mockResponse();

    requestIdMiddleware(req, res as Response, mockNext);

    expect(req.headers['x-request-id']).toBeDefined();
    expect(req.headers['x-request-id']).not.toBe('');
    expect(typeof req.headers['x-request-id']).toBe('string');
    expect(req.headers['x-request-id']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('should handle null request ID by generating new one', () => {
    const req = mockRequest({ 'x-request-id': null });
    const res = mockResponse();

    requestIdMiddleware(req, res as Response, mockNext);

    expect(req.headers['x-request-id']).toBeDefined();
    expect(req.headers['x-request-id']).not.toBe(null);
    expect(typeof req.headers['x-request-id']).toBe('string');
  });
});

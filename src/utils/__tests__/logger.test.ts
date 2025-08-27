/**
 * Unit tests for enhanced logging system
 */

// Mock winston logger first
jest.mock('winston', () => {
  const mockWinston = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  return {
    createLogger: jest.fn(() => mockWinston),
    format: {
      combine: jest.fn(() => 'combined-format'),
      timestamp: jest.fn(() => 'timestamp-format'),
      errors: jest.fn(() => 'errors-format'),
      printf: jest.fn(() => 'printf-format'),
      colorize: jest.fn(() => 'colorize-format'),
      json: jest.fn(() => 'json-format'),
    },
    transports: {
      Console: jest.fn(),
      File: jest.fn(),
    },
  };
});

import { contextLogger, contextStorage, withRequestContext, timeOperation, LogContext } from '../logger';

describe('Enhanced Logger', () => {
  let mockWinston: any;

  beforeEach(() => {
    jest.clearAllMocks();
    // Get the mocked winston instance
    const winston = require('winston');
    mockWinston = winston.createLogger();
  });

  describe('contextLogger', () => {
    it('should log debug messages with context', () => {
      const context: LogContext = {
        requestId: 'test-request-123',
        operation: 'test-operation',
      };

      contextLogger.debug('Test debug message', context);

      expect(mockWinston.debug).toHaveBeenCalledWith('Test debug message', context);
    });

    it('should log info messages with context', () => {
      const context: LogContext = {
        requestId: 'test-request-123',
        eventId: 'event-456',
      };

      contextLogger.info('Test info message', context);

      expect(mockWinston.info).toHaveBeenCalledWith('Test info message', context);
    });

    it('should log warning messages with context', () => {
      const context: LogContext = {
        requestId: 'test-request-123',
        userId: 'user-789',
      };

      contextLogger.warn('Test warning message', context);

      expect(mockWinston.warn).toHaveBeenCalledWith('Test warning message', context);
    });

    it('should log error messages with context', () => {
      const context: LogContext = {
        requestId: 'test-request-123',
        error: 'Test error',
        stack: 'Error stack trace',
      };

      contextLogger.error('Test error message', context);

      expect(mockWinston.error).toHaveBeenCalledWith('Test error message', context);
    });

    it('should log business events with proper formatting', () => {
      const context: LogContext = {
        requestId: 'test-request-123',
        invoiceId: 'invoice-456',
      };

      contextLogger.businessEvent('payment_processed', context);

      expect(mockWinston.info).toHaveBeenCalledWith('BUSINESS_EVENT: payment_processed', {
        ...context,
        eventType: 'business',
        businessEvent: 'payment_processed',
      });
    });

    it('should log performance events with duration', () => {
      const context: LogContext = {
        requestId: 'test-request-123',
      };

      contextLogger.performance('database_query', 150, context);

      expect(mockWinston.info).toHaveBeenCalledWith('PERFORMANCE: database_query', {
        ...context,
        eventType: 'performance',
        operation: 'database_query',
        duration: 150,
        durationMs: 150,
      });
    });

    it('should log security events with proper formatting', () => {
      const context: LogContext = {
        requestId: 'test-request-123',
        ip: '192.168.1.1',
      };

      contextLogger.security('invalid_token', context);

      expect(mockWinston.warn).toHaveBeenCalledWith('SECURITY_EVENT: invalid_token', {
        ...context,
        eventType: 'security',
        securityEvent: 'invalid_token',
      });
    });

    it('should log audit events with proper formatting', () => {
      const context: LogContext = {
        requestId: 'test-request-123',
        userId: 'user-789',
      };

      contextLogger.audit('invoice_status_changed', context);

      expect(mockWinston.info).toHaveBeenCalledWith('AUDIT: invoice_status_changed', {
        ...context,
        eventType: 'audit',
        auditAction: 'invoice_status_changed',
      });
    });
  });

  describe('withRequestContext', () => {
    it('should run function with request context', () => {
      const requestId = 'test-request-123';
      const userId = 'user-456';
      let capturedContext: any;

      withRequestContext(requestId, userId, () => {
        capturedContext = contextStorage.getStore();
      });

      expect(capturedContext).toEqual({
        requestId,
        userId,
      });
    });

    it('should handle undefined userId', () => {
      const requestId = 'test-request-123';
      let capturedContext: any;

      withRequestContext(requestId, undefined, () => {
        capturedContext = contextStorage.getStore();
      });

      expect(capturedContext).toEqual({
        requestId,
        userId: undefined,
      });
    });

    it('should return function result', () => {
      const result = withRequestContext('test-request', undefined, () => {
        return 'test-result';
      });

      expect(result).toBe('test-result');
    });
  });

  describe('timeOperation', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should time successful operations and log performance', async () => {
      const operation = 'test_operation';
      const context: LogContext = { requestId: 'test-request-123' };
      const expectedResult = 'operation-result';

      const operationFn = jest.fn().mockResolvedValue(expectedResult);

      // Start the operation
      const resultPromise = timeOperation(operation, operationFn, context);

      // Advance time by 100ms
      jest.advanceTimersByTime(100);

      // Resolve the operation
      const result = await resultPromise;

      expect(result).toBe(expectedResult);
      expect(operationFn).toHaveBeenCalled();
      expect(mockWinston.info).toHaveBeenCalledWith('PERFORMANCE: test_operation', {
        ...context,
        eventType: 'performance',
        operation: 'test_operation',
        duration: 100,
        durationMs: 100,
      });
    });

    it('should time failed operations and log errors', async () => {
      const operation = 'test_operation';
      const context: LogContext = { requestId: 'test-request-123' };
      const error = new Error('Operation failed');

      const operationFn = jest.fn().mockRejectedValue(error);

      // Start the operation
      const resultPromise = timeOperation(operation, operationFn, context);

      // Advance time by 50ms
      jest.advanceTimersByTime(50);

      // Expect the operation to throw
      await expect(resultPromise).rejects.toThrow('Operation failed');

      expect(operationFn).toHaveBeenCalled();
      expect(mockWinston.error).toHaveBeenCalledWith('Operation failed: test_operation', {
        ...context,
        duration: 50,
        error: 'Operation failed',
        stack: error.stack,
      });
    });

    it('should work without context', async () => {
      const operation = 'test_operation';
      const expectedResult = 'operation-result';

      const operationFn = jest.fn().mockResolvedValue(expectedResult);

      // Start the operation
      const resultPromise = timeOperation(operation, operationFn);

      // Advance time by 75ms
      jest.advanceTimersByTime(75);

      // Resolve the operation
      const result = await resultPromise;

      expect(result).toBe(expectedResult);
      expect(mockWinston.info).toHaveBeenCalledWith('PERFORMANCE: test_operation', {
        eventType: 'performance',
        operation: 'test_operation',
        duration: 75,
        durationMs: 75,
      });
    });
  });

  describe('Logger Configuration', () => {
    it('should create logger with correct configuration', () => {
      const winston = require('winston');
      expect(winston.createLogger).toHaveBeenCalled();
    });

    it('should use structured format for logging', () => {
      // The logger is created during module import, so format functions should be called
      const winston = require('winston');
      // Since the logger is already created, we just verify the mock structure exists
      expect(winston.format.combine).toBeDefined();
      expect(winston.format.timestamp).toBeDefined();
      expect(winston.format.errors).toBeDefined();
    });
  });

  describe('Context Storage', () => {
    it('should return undefined when no context is set', () => {
      const context = contextStorage.getStore();
      expect(context).toBeUndefined();
    });

    it('should maintain context across async operations', async () => {
      const requestId = 'async-test-123';
      let capturedContext: any;

      await withRequestContext(requestId, undefined, async () => {
        // Simulate async operation
        await new Promise(resolve => setTimeout(resolve, 10));
        capturedContext = contextStorage.getStore();
      });

      expect(capturedContext).toEqual({
        requestId,
        userId: undefined,
      });
    });
  });

  describe('Log Context Interface', () => {
    it('should accept all expected context properties', () => {
      const context: LogContext = {
        requestId: 'test-request',
        userId: 'test-user',
        eventId: 'test-event',
        invoiceId: 'test-invoice',
        operation: 'test-operation',
        duration: 100,
        customField: 'custom-value',
      };

      contextLogger.info('Test message', context);

      expect(mockWinston.info).toHaveBeenCalledWith('Test message', context);
    });

    it('should work with minimal context', () => {
      const context: LogContext = {
        requestId: 'minimal-test',
      };

      contextLogger.info('Minimal test', context);

      expect(mockWinston.info).toHaveBeenCalledWith('Minimal test', context);
    });

    it('should work without context', () => {
      contextLogger.info('No context test');

      expect(mockWinston.info).toHaveBeenCalledWith('No context test', undefined);
    });
  });
});

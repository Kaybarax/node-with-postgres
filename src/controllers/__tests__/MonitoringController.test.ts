/**
 * Unit tests for MonitoringController
 */

import { Request, Response } from 'express';
import { DefaultMonitoringController } from '../MonitoringController';
import { HealthChecker, HealthStatus } from '../../monitoring/HealthChecker';
import { MetricsCollector, Metrics } from '../../monitoring/MetricsCollector';
import { contextLogger } from '../../utils/logger';

// Mock dependencies
jest.mock('../../utils/logger', () => ({
  contextLogger: {
    info: jest.fn(),
    debug: jest.fn(),
    error: jest.fn(),
    audit: jest.fn(),
  },
}));

describe('MonitoringController', () => {
  let controller: DefaultMonitoringController;
  let mockHealthChecker: jest.Mocked<HealthChecker>;
  let mockMetricsCollector: jest.Mocked<MetricsCollector>;
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;

  beforeEach(() => {
    jest.clearAllMocks();

    mockHealthChecker = {
      checkHealth: jest.fn(),
      checkDatabase: jest.fn(),
      checkEventQueue: jest.fn(),
    };

    mockMetricsCollector = {
      recordRequest: jest.fn(),
      recordEvent: jest.fn(),
      getMetrics: jest.fn(),
      resetMetrics: jest.fn(),
    };

    mockRequest = {
      headers: {
        'x-request-id': 'test-request-123',
      },
    };

    mockResponse = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };

    controller = new DefaultMonitoringController(mockHealthChecker, mockMetricsCollector);
  });

  describe('healthCheck', () => {
    it('should return healthy status with 200', async () => {
      const healthStatus: HealthStatus = {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        checks: {
          database: { status: 'healthy', responseTime: 10 },
          eventQueue: { status: 'healthy', responseTime: 15 },
        },
        uptime: 12345,
        version: '1.0.0',
      };

      mockHealthChecker.checkHealth.mockResolvedValue(healthStatus);

      await controller.healthCheck(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(200);
      expect(mockResponse.json).toHaveBeenCalledWith(healthStatus);
      expect(contextLogger.info).toHaveBeenCalledWith('Health check requested', { requestId: 'test-request-123' });
    });

    it('should return degraded status with 200', async () => {
      const healthStatus: HealthStatus = {
        status: 'degraded',
        timestamp: new Date().toISOString(),
        checks: {
          database: { status: 'healthy', responseTime: 10 },
          eventQueue: { status: 'unhealthy', responseTime: 15, message: 'High failure rate' },
        },
        uptime: 12345,
        version: '1.0.0',
      };

      mockHealthChecker.checkHealth.mockResolvedValue(healthStatus);

      await controller.healthCheck(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(200);
      expect(mockResponse.json).toHaveBeenCalledWith(healthStatus);
    });

    it('should return unhealthy status with 503', async () => {
      const healthStatus: HealthStatus = {
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        checks: {
          database: { status: 'unhealthy', responseTime: 10, message: 'Connection failed' },
          eventQueue: { status: 'healthy', responseTime: 15 },
        },
        uptime: 12345,
        version: '1.0.0',
      };

      mockHealthChecker.checkHealth.mockResolvedValue(healthStatus);

      await controller.healthCheck(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(503);
      expect(mockResponse.json).toHaveBeenCalledWith(healthStatus);
    });

    it('should handle health check errors', async () => {
      mockHealthChecker.checkHealth.mockRejectedValue(new Error('Health check failed'));

      await controller.healthCheck(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(500);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'unhealthy',
          error: 'Health check failed',
          message: 'Health check failed',
        }),
      );
      expect(contextLogger.error).toHaveBeenCalled();
    });
  });

  describe('healthCheckLiveness', () => {
    it('should return alive status', async () => {
      await controller.healthCheckLiveness(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(200);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'alive',
          uptime: expect.any(Number),
          memory: expect.objectContaining({
            heapUsed: expect.any(Number),
            heapTotal: expect.any(Number),
          }),
        }),
      );
    });

    it('should handle liveness check errors', async () => {
      // Mock process.uptime to throw an error
      const originalUptime = process.uptime;
      process.uptime = jest.fn().mockImplementation(() => {
        throw new Error('Process error');
      });

      await controller.healthCheckLiveness(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(500);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'dead',
          error: 'Process error',
        }),
      );

      process.uptime = originalUptime;
    });
  });

  describe('healthCheckReadiness', () => {
    it('should return ready status when dependencies are healthy', async () => {
      mockHealthChecker.checkDatabase.mockResolvedValue({
        status: 'healthy',
        responseTime: 10,
      });

      mockHealthChecker.checkEventQueue.mockResolvedValue({
        status: 'healthy',
        responseTime: 15,
      });

      await controller.healthCheckReadiness(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(200);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'ready',
          checks: {
            database: { status: 'healthy', responseTime: 10 },
            eventQueue: { status: 'healthy', responseTime: 15 },
          },
        }),
      );
    });

    it('should return not ready status when database is unhealthy', async () => {
      mockHealthChecker.checkDatabase.mockResolvedValue({
        status: 'unhealthy',
        responseTime: 10,
        message: 'Connection failed',
      });

      mockHealthChecker.checkEventQueue.mockResolvedValue({
        status: 'healthy',
        responseTime: 15,
      });

      await controller.healthCheckReadiness(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(503);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'not_ready',
        }),
      );
    });

    it('should handle readiness check errors', async () => {
      mockHealthChecker.checkDatabase.mockRejectedValue(new Error('Database check failed'));

      await controller.healthCheckReadiness(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(503);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'not_ready',
          error: 'Database check failed',
        }),
      );
    });
  });

  describe('getMetrics', () => {
    it('should return metrics successfully', async () => {
      const metrics: Metrics = {
        requests: {
          total: 100,
          successful: 95,
          failed: 5,
          averageResponseTime: 150,
          requestsPerSecond: 2.5,
        },
        events: {
          processed: 80,
          failed: 3,
          averageProcessingTime: 200,
          queueDepth: 5,
        },
        system: {
          uptime: 12345,
          memoryUsage: process.memoryUsage(),
          cpuUsage: process.cpuUsage(),
        },
        timestamp: new Date().toISOString(),
      };

      mockMetricsCollector.getMetrics.mockReturnValue(metrics);

      await controller.getMetrics(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(200);
      expect(mockResponse.json).toHaveBeenCalledWith(metrics);
      expect(contextLogger.debug).toHaveBeenCalledWith('Metrics requested', { requestId: 'test-request-123' });
    });

    it('should handle metrics collection errors', async () => {
      mockMetricsCollector.getMetrics.mockImplementation(() => {
        throw new Error('Metrics collection failed');
      });

      await controller.getMetrics(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(500);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'Failed to retrieve metrics',
          message: 'Metrics collection failed',
        }),
      );
    });
  });

  describe('resetMetrics', () => {
    it('should reset metrics successfully', async () => {
      await controller.resetMetrics(mockRequest as Request, mockResponse as Response);

      expect(mockMetricsCollector.resetMetrics).toHaveBeenCalled();
      expect(mockResponse.status).toHaveBeenCalledWith(200);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Metrics reset successfully',
        }),
      );
      expect(contextLogger.audit).toHaveBeenCalledWith('metrics_reset', { requestId: 'test-request-123' });
    });

    it('should handle metrics reset errors', async () => {
      mockMetricsCollector.resetMetrics.mockImplementation(() => {
        throw new Error('Reset failed');
      });

      await controller.resetMetrics(mockRequest as Request, mockResponse as Response);

      expect(mockResponse.status).toHaveBeenCalledWith(500);
      expect(mockResponse.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'Failed to reset metrics',
          message: 'Reset failed',
        }),
      );
    });
  });
});

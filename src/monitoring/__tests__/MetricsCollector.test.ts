/**
 * Unit tests for MetricsCollector
 */

import { DefaultMetricsCollector, RequestMetric, EventMetric } from '../MetricsCollector';
import { contextLogger } from '../../utils/logger';

// Mock logger
jest.mock('../../utils/logger', () => ({
  contextLogger: {
    debug: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
  },
}));

describe('MetricsCollector', () => {
  let metricsCollector: DefaultMetricsCollector;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2023-01-01T00:00:00.000Z'));
    metricsCollector = new DefaultMetricsCollector();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('recordRequest', () => {
    it('should record request metrics', () => {
      const metric: RequestMetric = {
        timestamp: Date.now(),
        method: 'POST',
        url: '/webhooks/payments',
        statusCode: 200,
        responseTime: 150,
        success: true,
      };

      metricsCollector.recordRequest(metric);

      const metrics = metricsCollector.getMetrics();
      expect(metrics.requests.total).toBe(1);
      expect(metrics.requests.successful).toBe(1);
      expect(metrics.requests.failed).toBe(0);
      expect(metrics.requests.averageResponseTime).toBe(150);
    });

    it('should record failed requests', () => {
      const metric: RequestMetric = {
        timestamp: Date.now(),
        method: 'POST',
        url: '/webhooks/payments',
        statusCode: 500,
        responseTime: 200,
        success: false,
      };

      metricsCollector.recordRequest(metric);

      const metrics = metricsCollector.getMetrics();
      expect(metrics.requests.total).toBe(1);
      expect(metrics.requests.successful).toBe(0);
      expect(metrics.requests.failed).toBe(1);
    });

    it('should limit stored metrics to prevent memory leaks', () => {
      // Record more than maxMetricsCount (1000)
      for (let i = 0; i < 1100; i++) {
        const metric: RequestMetric = {
          timestamp: Date.now(),
          method: 'GET',
          url: '/test',
          statusCode: 200,
          responseTime: 100,
          success: true,
        };
        metricsCollector.recordRequest(metric);
      }

      const metrics = metricsCollector.getMetrics();
      expect(metrics.requests.total).toBe(1000); // Should be limited to maxMetricsCount
    });
  });

  describe('recordEvent', () => {
    it('should record event metrics', () => {
      const metric: EventMetric = {
        timestamp: Date.now(),
        eventType: 'payment_webhook',
        processingTime: 250,
        success: true,
      };

      metricsCollector.recordEvent(metric);

      const metrics = metricsCollector.getMetrics();
      expect(metrics.events.processed).toBe(1);
      expect(metrics.events.failed).toBe(0);
      expect(metrics.events.averageProcessingTime).toBe(250);
    });

    it('should record failed events', () => {
      const metric: EventMetric = {
        timestamp: Date.now(),
        eventType: 'payment_webhook',
        processingTime: 300,
        success: false,
      };

      metricsCollector.recordEvent(metric);

      const metrics = metricsCollector.getMetrics();
      expect(metrics.events.processed).toBe(0);
      expect(metrics.events.failed).toBe(1);
    });
  });

  describe('getMetrics', () => {
    it('should return empty metrics when no data recorded', () => {
      const metrics = metricsCollector.getMetrics();

      expect(metrics.requests.total).toBe(0);
      expect(metrics.requests.successful).toBe(0);
      expect(metrics.requests.failed).toBe(0);
      expect(metrics.requests.averageResponseTime).toBe(0);
      expect(metrics.requests.requestsPerSecond).toBe(0);

      expect(metrics.events.processed).toBe(0);
      expect(metrics.events.failed).toBe(0);
      expect(metrics.events.averageProcessingTime).toBe(0);

      expect(metrics.system.uptime).toBeGreaterThanOrEqual(0);
      expect(metrics.timestamp).toBeDefined();
    });

    it('should calculate average response time correctly', () => {
      const metrics: RequestMetric[] = [
        { timestamp: Date.now(), method: 'GET', url: '/test', statusCode: 200, responseTime: 100, success: true },
        { timestamp: Date.now(), method: 'GET', url: '/test', statusCode: 200, responseTime: 200, success: true },
        { timestamp: Date.now(), method: 'GET', url: '/test', statusCode: 200, responseTime: 300, success: true },
      ];

      metrics.forEach(metric => metricsCollector.recordRequest(metric));

      const result = metricsCollector.getMetrics();
      expect(result.requests.averageResponseTime).toBe(200); // (100 + 200 + 300) / 3
    });

    it('should calculate requests per second', () => {
      const now = Date.now();

      // Record requests over different time periods
      const metrics: RequestMetric[] = [
        { timestamp: now - 30000, method: 'GET', url: '/test', statusCode: 200, responseTime: 100, success: true }, // 30s ago
        { timestamp: now - 15000, method: 'GET', url: '/test', statusCode: 200, responseTime: 100, success: true }, // 15s ago
        { timestamp: now - 5000, method: 'GET', url: '/test', statusCode: 200, responseTime: 100, success: true }, // 5s ago
      ];

      metrics.forEach(metric => metricsCollector.recordRequest(metric));

      const result = metricsCollector.getMetrics();
      expect(result.requests.requestsPerSecond).toBeGreaterThan(0);
    });

    it('should include system metrics', () => {
      const metrics = metricsCollector.getMetrics();

      expect(metrics.system.uptime).toBeGreaterThanOrEqual(0);
      expect(metrics.system.memoryUsage).toBeDefined();
      expect(metrics.system.memoryUsage.heapUsed).toBeGreaterThan(0);
      expect(metrics.system.cpuUsage).toBeDefined();
    });
  });

  describe('resetMetrics', () => {
    it('should clear all recorded metrics', () => {
      // Record some metrics
      metricsCollector.recordRequest({
        timestamp: Date.now(),
        method: 'GET',
        url: '/test',
        statusCode: 200,
        responseTime: 100,
        success: true,
      });

      metricsCollector.recordEvent({
        timestamp: Date.now(),
        eventType: 'test_event',
        processingTime: 200,
        success: true,
      });

      // Verify metrics exist
      let metrics = metricsCollector.getMetrics();
      expect(metrics.requests.total).toBe(1);
      expect(metrics.events.processed).toBe(1);

      // Reset metrics
      metricsCollector.resetMetrics();

      // Verify metrics are cleared
      metrics = metricsCollector.getMetrics();
      expect(metrics.requests.total).toBe(0);
      expect(metrics.events.processed).toBe(0);
    });
  });

  describe('cleanup', () => {
    it('should remove old metrics automatically', () => {
      const oldTimestamp = Date.now() - 6 * 60 * 1000; // 6 minutes ago (older than 5 minute threshold)
      const recentTimestamp = Date.now() - 2 * 60 * 1000; // 2 minutes ago

      // Record old and recent metrics
      metricsCollector.recordRequest({
        timestamp: oldTimestamp,
        method: 'GET',
        url: '/old',
        statusCode: 200,
        responseTime: 100,
        success: true,
      });

      metricsCollector.recordRequest({
        timestamp: recentTimestamp,
        method: 'GET',
        url: '/recent',
        statusCode: 200,
        responseTime: 100,
        success: true,
      });

      // Trigger cleanup by advancing time and calling the internal cleanup method
      jest.advanceTimersByTime(61 * 1000); // Advance 61 seconds to trigger cleanup

      // The cleanup should have removed old metrics
      const metrics = metricsCollector.getMetrics();
      expect(metrics.requests.total).toBe(1); // Only recent metric should remain
    });
  });
});

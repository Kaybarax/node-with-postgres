/**
 * Unit tests for HealthChecker
 */

import { DefaultHealthChecker } from '../HealthChecker';
import { contextLogger } from '../../utils/logger';
import { db } from '../../database/connection';
import { DefaultEventQueueService } from '../../services/EventQueueService';

// Mock dependencies
jest.mock('../../utils/logger', () => ({
  contextLogger: {
    debug: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('../../database/connection', () => ({
  db: {
    query: jest.fn(),
  },
}));
jest.mock('../../services/EventQueueService');

describe('HealthChecker', () => {
  let healthChecker: DefaultHealthChecker;
  let mockConnection: any;
  let mockEventQueueService: jest.Mocked<DefaultEventQueueService>;

  beforeEach(() => {
    jest.clearAllMocks();

    mockEventQueueService = {
      getQueueStats: jest.fn(),
    } as any;

    healthChecker = new DefaultHealthChecker();
    // Replace the internal service with our mock
    (healthChecker as any).eventQueueService = mockEventQueueService;
  });

  describe('checkHealth', () => {
    it('should return healthy status when all checks pass', async () => {
      // Mock successful database check
      (db.query as jest.Mock).mockResolvedValue({
        rows: [{ health_check: 1 }],
      });

      // Mock successful queue check
      mockEventQueueService.getQueueStats.mockResolvedValue({
        pending: 5,
        processing: 2,
        completed: 90,
        failed: 3,
      });

      const result = await healthChecker.checkHealth();

      expect(result.status).toBe('healthy');
      expect(result.checks.database?.status).toBe('healthy');
      expect(result.checks.eventQueue?.status).toBe('healthy');
      expect(result.checks.memory?.status).toBe('healthy');
      // Uptime can be 0ms if the health check runs immediately after instantiation
      expect(result.uptime).toBeGreaterThanOrEqual(0);
      expect(result.version).toBe('1.0.0');
    });

    it('should return unhealthy status when database check fails', async () => {
      // Mock database failure
      (db.query as jest.Mock).mockRejectedValue(new Error('Database connection failed'));

      // Mock successful queue check
      mockEventQueueService.getQueueStats.mockResolvedValue({
        pending: 5,
        processing: 2,
        completed: 90,
        failed: 3,
      });

      const result = await healthChecker.checkHealth();

      expect(result.status).toBe('unhealthy');
      expect(result.checks.database?.status).toBe('unhealthy');
      expect(result.checks.database?.message).toContain('Database connection failed');
    });

    it('should return degraded status when queue has high failure rate', async () => {
      // Mock successful database check
      (db.query as jest.Mock).mockResolvedValue({
        rows: [{ health_check: 1 }],
      });

      // Mock queue with high failure rate
      mockEventQueueService.getQueueStats.mockResolvedValue({
        pending: 5,
        processing: 2,
        completed: 70,
        failed: 25, // 25% failure rate
      });

      const result = await healthChecker.checkHealth();

      expect(result.status).toBe('degraded');
      expect(result.checks.eventQueue?.status).toBe('unhealthy');
      expect(result.checks.eventQueue?.message).toContain('High failure rate');
    });
  });

  describe('checkDatabase', () => {
    it('should return healthy when database query succeeds', async () => {
      (db.query as jest.Mock).mockResolvedValue({
        rows: [{ health_check: 1 }],
      });

      // Advance time to ensure responseTime > 0
      jest.advanceTimersByTime(10);

      const result = await healthChecker.checkDatabase();

      expect(result.status).toBe('healthy');
      expect(result.responseTime).toBeGreaterThanOrEqual(0);
      expect(db.query).toHaveBeenCalledWith('SELECT 1 as health_check');
    });

    it('should return unhealthy when database connection fails', async () => {
      (db.query as jest.Mock).mockRejectedValue(new Error('Connection timeout'));

      // Advance time to ensure responseTime > 0
      jest.advanceTimersByTime(10);

      const result = await healthChecker.checkDatabase();

      expect(result.status).toBe('unhealthy');
      expect(result.message).toContain('Connection timeout');
      expect(result.responseTime).toBeGreaterThanOrEqual(0);
    });

    it('should return unhealthy when query returns unexpected result', async () => {
      (db.query as jest.Mock).mockResolvedValue({
        rows: [],
      });

      const result = await healthChecker.checkDatabase();

      expect(result.status).toBe('unhealthy');
      expect(result.message).toContain('unexpected result');
    });
  });

  describe('checkEventQueue', () => {
    it('should return healthy when queue statistics are good', async () => {
      mockEventQueueService.getQueueStats.mockResolvedValue({
        pending: 5,
        processing: 2,
        completed: 90,
        failed: 3,
      });

      const result = await healthChecker.checkEventQueue();

      expect(result.status).toBe('healthy');
      expect(result.details).toEqual({
        total: 100, // 5 + 2 + 90 + 3
        pending: 5,
        processing: 2,
        completed: 90,
        failed: 3,
        failureRate: '3.0%',
      });
    });

    it('should return unhealthy when failure rate is high', async () => {
      mockEventQueueService.getQueueStats.mockResolvedValue({
        pending: 5,
        processing: 2,
        completed: 70,
        failed: 25,
      });

      const result = await healthChecker.checkEventQueue();

      expect(result.status).toBe('unhealthy');
      expect(result.message).toContain('High failure rate: 24.5%'); // 25/102 = 24.5%
    });

    it('should return unhealthy when queue statistics fail', async () => {
      mockEventQueueService.getQueueStats.mockRejectedValue(new Error('Queue unavailable'));

      const result = await healthChecker.checkEventQueue();

      expect(result.status).toBe('unhealthy');
      expect(result.message).toContain('Queue unavailable');
    });
  });

  describe('memory check', () => {
    it('should return healthy when memory usage is normal', () => {
      // Mock process.memoryUsage to return normal values
      const originalMemoryUsage = process.memoryUsage;
      (process as any).memoryUsage = jest.fn().mockReturnValue({
        rss: 100 * 1024 * 1024, // 100MB
        heapTotal: 80 * 1024 * 1024, // 80MB
        heapUsed: 60 * 1024 * 1024, // 60MB
        external: 10 * 1024 * 1024, // 10MB
        arrayBuffers: 5 * 1024 * 1024, // 5MB
      });

      const result = (healthChecker as any).checkMemoryUsage();

      expect(result.status).toBe('healthy');
      expect(result.details.heapUsed).toBe(60);

      process.memoryUsage = originalMemoryUsage;
    });

    it('should return unhealthy when memory usage is high', () => {
      // Mock process.memoryUsage to return high values
      const originalMemoryUsage = process.memoryUsage;
      (process as any).memoryUsage = jest.fn().mockReturnValue({
        rss: 600 * 1024 * 1024, // 600MB
        heapTotal: 550 * 1024 * 1024, // 550MB
        heapUsed: 520 * 1024 * 1024, // 520MB (over 500MB threshold)
        external: 20 * 1024 * 1024, // 20MB
        arrayBuffers: 10 * 1024 * 1024, // 10MB
      });

      const result = (healthChecker as any).checkMemoryUsage();

      expect(result.status).toBe('unhealthy');
      expect(result.message).toContain('High memory usage: 520MB');

      process.memoryUsage = originalMemoryUsage;
    });
  });
});

/**
 * Health check service for monitoring system status
 */

import { contextLogger } from '../utils/logger';
import { db } from '../database/connection';
import { DefaultEventQueueService } from '../services/EventQueueService';
import { PostgresEventQueueRepository } from '../repositories/EventQueueRepository';

export interface HealthStatus {
  status: 'healthy' | 'unhealthy' | 'degraded';
  timestamp: string;
  checks: {
    [key: string]: {
      status: 'healthy' | 'unhealthy';
      message?: string;
      responseTime?: number;
      details?: any;
    };
  };
  uptime: number;
  version: string;
}

export interface HealthChecker {
  checkHealth(): Promise<HealthStatus>;
  checkDatabase(): Promise<{ status: 'healthy' | 'unhealthy'; message?: string; responseTime: number }>;
  checkEventQueue(): Promise<{ status: 'healthy' | 'unhealthy'; message?: string; responseTime: number; details?: any }>;
}

export class DefaultHealthChecker implements HealthChecker {
  private startTime: number;
  private eventQueueService: DefaultEventQueueService;

  constructor() {
    this.startTime = Date.now();
    const eventQueueRepository = new PostgresEventQueueRepository();
    this.eventQueueService = new DefaultEventQueueService(eventQueueRepository);
  }

  /**
   * Perform comprehensive health check
   */
  async checkHealth(): Promise<HealthStatus> {
    const startTime = Date.now();
    
    contextLogger.debug('Starting health check');

    const checks: HealthStatus['checks'] = {};
    
    // Check database health
    try {
      checks.database = await this.checkDatabase();
    } catch (error) {
      checks.database = {
        status: 'unhealthy',
        message: `Database check failed: ${(error as Error).message}`,
        responseTime: Date.now() - startTime
      };
    }

    // Check event queue health
    try {
      checks.eventQueue = await this.checkEventQueue();
    } catch (error) {
      checks.eventQueue = {
        status: 'unhealthy',
        message: `Event queue check failed: ${(error as Error).message}`,
        responseTime: Date.now() - startTime
      };
    }

    // Check memory usage
    checks.memory = this.checkMemoryUsage();

    // Determine overall status
    const overallStatus = this.determineOverallStatus(checks);
    
    const healthStatus: HealthStatus = {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      checks,
      uptime: Date.now() - this.startTime,
      version: '1.0.0'
    };

    const totalResponseTime = Date.now() - startTime;
    
    contextLogger.info('Health check completed', {
      status: overallStatus,
      responseTime: totalResponseTime,
      checksCount: Object.keys(checks).length
    });

    return healthStatus;
  }

  /**
   * Check database connectivity and performance
   */
  async checkDatabase(): Promise<{ status: 'healthy' | 'unhealthy'; message?: string; responseTime: number }> {
    const startTime = Date.now();
    
    try {
      // Test basic connectivity with a simple query
      const result = await db.query('SELECT 1 as health_check');
      
      const responseTime = Date.now() - startTime;
      
      if (result.rows.length === 1 && result.rows[0].health_check === 1) {
        return {
          status: 'healthy',
          responseTime
        };
      } else {
        return {
          status: 'unhealthy',
          message: 'Database query returned unexpected result',
          responseTime
        };
      }
    } catch (error) {
      const responseTime = Date.now() - startTime;
      return {
        status: 'unhealthy',
        message: `Database connection failed: ${(error as Error).message}`,
        responseTime
      };
    }
  }

  /**
   * Check event queue health and statistics
   */
  async checkEventQueue(): Promise<{ status: 'healthy' | 'unhealthy'; message?: string; responseTime: number; details?: any }> {
    const startTime = Date.now();
    
    try {
      const stats = await this.eventQueueService.getQueueStats();
      const responseTime = Date.now() - startTime;
      
      // Calculate total events
      const total = stats.pending + stats.processing + stats.completed + stats.failed;
      
      // Consider queue unhealthy if there are too many failed events
      const failedRatio = total > 0 ? stats.failed / total : 0;
      const isHealthy = failedRatio < 0.1; // Less than 10% failure rate
      
      const result: { status: 'healthy' | 'unhealthy'; message?: string; responseTime: number; details?: any } = {
        status: isHealthy ? 'healthy' : 'unhealthy',
        responseTime,
        details: {
          total,
          pending: stats.pending,
          processing: stats.processing,
          completed: stats.completed,
          failed: stats.failed,
          failureRate: `${(failedRatio * 100).toFixed(1)}%`
        }
      };
      
      if (!isHealthy) {
        result.message = `High failure rate: ${(failedRatio * 100).toFixed(1)}%`;
      }
      
      return result;
    } catch (error) {
      const responseTime = Date.now() - startTime;
      return {
        status: 'unhealthy',
        message: `Event queue check failed: ${(error as Error).message}`,
        responseTime
      };
    }
  }

  /**
   * Check memory usage
   */
  private checkMemoryUsage(): { status: 'healthy' | 'unhealthy'; message?: string; details: any } {
    const memoryUsage = process.memoryUsage();
    const memoryUsageMB = {
      rss: Math.round(memoryUsage.rss / 1024 / 1024),
      heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024),
      heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024),
      external: Math.round(memoryUsage.external / 1024 / 1024)
    };

    // Consider unhealthy if heap usage is over 500MB (configurable threshold)
    const heapThresholdMB = parseInt(process.env.MEMORY_THRESHOLD_MB || '500');
    const isHealthy = memoryUsageMB.heapUsed < heapThresholdMB;

    const result: { status: 'healthy' | 'unhealthy'; message?: string; details: any } = {
      status: isHealthy ? 'healthy' : 'unhealthy',
      details: memoryUsageMB
    };
    
    if (!isHealthy) {
      result.message = `High memory usage: ${memoryUsageMB.heapUsed}MB`;
    }
    
    return result;
  }

  /**
   * Determine overall system status based on individual checks
   */
  private determineOverallStatus(checks: HealthStatus['checks']): 'healthy' | 'unhealthy' | 'degraded' {
    const statuses = Object.values(checks).map(check => check.status);
    
    if (statuses.every(status => status === 'healthy')) {
      return 'healthy';
    }
    
    if (statuses.some(status => status === 'unhealthy')) {
      // If database is unhealthy, system is unhealthy
      if (checks.database?.status === 'unhealthy') {
        return 'unhealthy';
      }
      // Otherwise, it's degraded
      return 'degraded';
    }
    
    return 'healthy';
  }
}
/**
 * Monitoring controller for health checks and metrics endpoints
 */

import { Request, Response } from 'express';
import { DefaultHealthChecker, HealthChecker } from '../monitoring/HealthChecker';
import { metricsCollector, MetricsCollector } from '../monitoring/MetricsCollector';
import { contextLogger } from '../utils/logger';

export interface MonitoringController {
  healthCheck(req: Request, res: Response): Promise<void>;
  healthCheckLiveness(req: Request, res: Response): Promise<void>;
  healthCheckReadiness(req: Request, res: Response): Promise<void>;
  getMetrics(req: Request, res: Response): Promise<void>;
  resetMetrics(req: Request, res: Response): Promise<void>;
}

export class DefaultMonitoringController implements MonitoringController {
  private healthChecker: HealthChecker;
  private metricsCollector: MetricsCollector;

  constructor(healthChecker?: HealthChecker, metrics?: MetricsCollector) {
    // Avoid accessing imported singletons in parameter default values to prevent
    // temporal dead zone issues in certain module load orders.
    this.healthChecker = healthChecker || new DefaultHealthChecker();
    this.metricsCollector = metrics || metricsCollector;
  }

  /**
   * Comprehensive health check endpoint
   * GET /health
   */
  async healthCheck(req: Request, res: Response): Promise<void> {
    const requestId = req.headers['x-request-id'] as string;
    
    try {
      contextLogger.info('Health check requested', { requestId });
      
      const healthStatus = await this.healthChecker.checkHealth();
      
      // Set appropriate HTTP status based on health
      const httpStatus = this.getHttpStatusFromHealth(healthStatus.status);
      
      res.status(httpStatus).json(healthStatus);
      
      contextLogger.info('Health check completed', {
        requestId,
        status: healthStatus.status,
        httpStatus
      });
      
    } catch (error) {
      contextLogger.error('Health check failed', {
        requestId,
        error: (error as Error).message,
        stack: (error as Error).stack
      });
      
      res.status(500).json({
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        error: 'Health check failed',
        message: (error as Error).message
      });
    }
  }

  /**
   * Liveness probe endpoint (Kubernetes-style)
   * GET /health/live
   */
  async healthCheckLiveness(req: Request, res: Response): Promise<void> {
    const requestId = req.headers['x-request-id'] as string;
    
    try {
      // Liveness check is simpler - just check if the service is running
      const uptime = process.uptime();
      const memoryUsage = process.memoryUsage();
      
      contextLogger.debug('Liveness check requested', { requestId });
      
      res.status(200).json({
        status: 'alive',
        timestamp: new Date().toISOString(),
        uptime: Math.round(uptime),
        memory: {
          heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024),
          heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024)
        }
      });
      
    } catch (error) {
      contextLogger.error('Liveness check failed', {
        requestId,
        error: (error as Error).message
      });
      
      res.status(500).json({
        status: 'dead',
        timestamp: new Date().toISOString(),
        error: (error as Error).message
      });
    }
  }

  /**
   * Readiness probe endpoint (Kubernetes-style)
   * GET /health/ready
   */
  async healthCheckReadiness(req: Request, res: Response): Promise<void> {
    const requestId = req.headers['x-request-id'] as string;
    
    try {
      contextLogger.debug('Readiness check requested', { requestId });
      
      // Check critical dependencies for readiness
      const dbCheck = await this.healthChecker.checkDatabase();
      const queueCheck = await this.healthChecker.checkEventQueue();
      
      const isReady = dbCheck.status === 'healthy' && queueCheck.status === 'healthy';
      const httpStatus = isReady ? 200 : 503;
      
      res.status(httpStatus).json({
        status: isReady ? 'ready' : 'not_ready',
        timestamp: new Date().toISOString(),
        checks: {
          database: dbCheck,
          eventQueue: queueCheck
        }
      });
      
      contextLogger.debug('Readiness check completed', {
        requestId,
        isReady,
        httpStatus
      });
      
    } catch (error) {
      contextLogger.error('Readiness check failed', {
        requestId,
        error: (error as Error).message
      });
      
      res.status(503).json({
        status: 'not_ready',
        timestamp: new Date().toISOString(),
        error: (error as Error).message
      });
    }
  }

  /**
   * Get system metrics
   * GET /metrics
   */
  async getMetrics(req: Request, res: Response): Promise<void> {
    const requestId = req.headers['x-request-id'] as string;
    
    try {
      contextLogger.debug('Metrics requested', { requestId });
      
      const metrics = this.metricsCollector.getMetrics();
      
      res.status(200).json(metrics);
      
      contextLogger.debug('Metrics returned', {
        requestId,
        totalRequests: metrics.requests.total,
        totalEvents: metrics.events.processed + metrics.events.failed
      });
      
    } catch (error) {
      contextLogger.error('Failed to get metrics', {
        requestId,
        error: (error as Error).message
      });
      
      res.status(500).json({
        error: 'Failed to retrieve metrics',
        message: (error as Error).message,
        timestamp: new Date().toISOString()
      });
    }
  }

  /**
   * Reset metrics (admin endpoint)
   * POST /metrics/reset
   */
  async resetMetrics(req: Request, res: Response): Promise<void> {
    const requestId = req.headers['x-request-id'] as string;
    
    try {
      contextLogger.info('Metrics reset requested', { requestId });
      
      this.metricsCollector.resetMetrics();
      
      res.status(200).json({
        message: 'Metrics reset successfully',
        timestamp: new Date().toISOString()
      });
      
      contextLogger.audit('metrics_reset', { requestId });
      
    } catch (error) {
      contextLogger.error('Failed to reset metrics', {
        requestId,
        error: (error as Error).message
      });
      
      res.status(500).json({
        error: 'Failed to reset metrics',
        message: (error as Error).message,
        timestamp: new Date().toISOString()
      });
    }
  }

  /**
   * Convert health status to appropriate HTTP status code
   */
  private getHttpStatusFromHealth(status: string): number {
    switch (status) {
      case 'healthy':
        return 200;
      case 'degraded':
        return 200; // Still operational
      case 'unhealthy':
        return 503; // Service unavailable
      default:
        return 500;
    }
  }
}
/**
 * Metrics collection service for monitoring system performance
 */

import { contextLogger } from '../utils/logger';

export interface Metrics {
  requests: {
    total: number;
    successful: number;
    failed: number;
    averageResponseTime: number;
    requestsPerSecond: number;
  };
  events: {
    processed: number;
    failed: number;
    averageProcessingTime: number;
    queueDepth: number;
  };
  system: {
    uptime: number;
    memoryUsage: NodeJS.MemoryUsage;
    cpuUsage: NodeJS.CpuUsage;
  };
  timestamp: string;
}

export interface RequestMetric {
  timestamp: number;
  method: string;
  url: string;
  statusCode: number;
  responseTime: number;
  success: boolean;
}

export interface EventMetric {
  timestamp: number;
  eventType: string;
  processingTime: number;
  success: boolean;
}

export interface MetricsCollector {
  recordRequest(metric: RequestMetric): void;
  recordEvent(metric: EventMetric): void;
  getMetrics(): Metrics;
  resetMetrics(): void;
}

export class DefaultMetricsCollector implements MetricsCollector {
  private requests: RequestMetric[] = [];
  private events: EventMetric[] = [];
  private startTime: number;
  private lastCpuUsage: NodeJS.CpuUsage;
  private cleanupTimer: NodeJS.Timeout | undefined;

  // Configuration
  private readonly maxMetricsAge = 5 * 60 * 1000; // 5 minutes
  private readonly maxMetricsCount = 1000; // Maximum metrics to keep in memory

  constructor() {
    this.startTime = Date.now();
    this.lastCpuUsage = process.cpuUsage();
    
    // Clean up old metrics periodically (disabled in test environment to avoid open handle warnings)
    const isTestEnv = process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID !== undefined;
    if (!isTestEnv) {
      this.cleanupTimer = setInterval(() => {
        this.cleanupOldMetrics();
      }, 60 * 1000); // Every minute
    }
  }

  /**
   * Record HTTP request metrics
   */
  recordRequest(metric: RequestMetric): void {
    this.requests.push(metric);
    
    // Keep only recent metrics
    if (this.requests.length > this.maxMetricsCount) {
      this.requests = this.requests.slice(-this.maxMetricsCount);
    }

    contextLogger.debug('Request metric recorded', {
      method: metric.method,
      url: metric.url,
      statusCode: metric.statusCode,
      responseTime: metric.responseTime,
      success: metric.success
    });
  }

  /**
   * Record event processing metrics
   */
  recordEvent(metric: EventMetric): void {
    this.events.push(metric);
    
    // Keep only recent metrics
    if (this.events.length > this.maxMetricsCount) {
      this.events = this.events.slice(-this.maxMetricsCount);
    }

    contextLogger.debug('Event metric recorded', {
      eventType: metric.eventType,
      processingTime: metric.processingTime,
      success: metric.success
    });
  }

  /**
   * Get current metrics summary
   */
  getMetrics(): Metrics {
    const now = Date.now();
    const recentRequests = this.getRecentMetrics(this.requests, now);
    const recentEvents = this.getRecentMetrics(this.events, now);

    return {
      requests: this.calculateRequestMetrics(recentRequests, now),
      events: this.calculateEventMetrics(recentEvents),
      system: this.getSystemMetrics(),
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Reset all collected metrics
   */
  resetMetrics(): void {
    this.requests = [];
    this.events = [];
    this.startTime = Date.now();
    this.lastCpuUsage = process.cpuUsage();
    
    contextLogger.info('Metrics reset');
  }

  /**
   * Calculate request metrics from recent data
   */
  private calculateRequestMetrics(requests: RequestMetric[], now: number): Metrics['requests'] {
    if (requests.length === 0) {
      return {
        total: 0,
        successful: 0,
        failed: 0,
        averageResponseTime: 0,
        requestsPerSecond: 0
      };
    }

    const successful = requests.filter(r => r.success).length;
    const failed = requests.length - successful;
    const totalResponseTime = requests.reduce((sum, r) => sum + r.responseTime, 0);
    const averageResponseTime = totalResponseTime / requests.length;

    // Calculate requests per second over the last minute
    const oneMinuteAgo = now - 60 * 1000;
    const recentRequests = requests.filter(r => r.timestamp > oneMinuteAgo);
    const requestsPerSecond = recentRequests.length / 60;

    return {
      total: requests.length,
      successful,
      failed,
      averageResponseTime: Math.round(averageResponseTime),
      requestsPerSecond: Math.round(requestsPerSecond * 100) / 100 // Round to 2 decimal places
    };
  }

  /**
   * Calculate event metrics from recent data
   */
  private calculateEventMetrics(events: EventMetric[]): Metrics['events'] {
    if (events.length === 0) {
      return {
        processed: 0,
        failed: 0,
        averageProcessingTime: 0,
        queueDepth: 0 // This would need to be provided externally
      };
    }

    const successful = events.filter(e => e.success).length;
    const failed = events.length - successful;
    const totalProcessingTime = events.reduce((sum, e) => sum + e.processingTime, 0);
    const averageProcessingTime = totalProcessingTime / events.length;

    return {
      processed: successful,
      failed,
      averageProcessingTime: Math.round(averageProcessingTime),
      queueDepth: 0 // This would be updated by the queue service
    };
  }

  /**
   * Get system metrics
   */
  private getSystemMetrics(): Metrics['system'] {
    const currentCpuUsage = process.cpuUsage(this.lastCpuUsage);
    this.lastCpuUsage = process.cpuUsage();

    return {
      uptime: Date.now() - this.startTime,
      memoryUsage: process.memoryUsage(),
      cpuUsage: currentCpuUsage
    };
  }

  /**
   * Get metrics from the specified time window
   */
  private getRecentMetrics<T extends { timestamp: number }>(metrics: T[], now: number): T[] {
    const cutoff = now - this.maxMetricsAge;
    return metrics.filter(m => m.timestamp > cutoff);
  }

  /**
   * Clean up old metrics to prevent memory leaks
   */
  private cleanupOldMetrics(): void {
    const now = Date.now();
    const cutoff = now - this.maxMetricsAge;
    
    const requestsBefore = this.requests.length;
    const eventsBefore = this.events.length;
    
    this.requests = this.requests.filter(r => r.timestamp > cutoff);
    this.events = this.events.filter(e => e.timestamp > cutoff);
    
    const requestsRemoved = requestsBefore - this.requests.length;
    const eventsRemoved = eventsBefore - this.events.length;
    
    if (requestsRemoved > 0 || eventsRemoved > 0) {
      contextLogger.debug('Old metrics cleaned up', {
        requestsRemoved,
        eventsRemoved,
        remainingRequests: this.requests.length,
        remainingEvents: this.events.length
      });
    }
  }

  /**
   * Stop background timers (useful for tests to prevent open handle warnings)
   */
  public stop(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }
}

// Singleton instance
export const metricsCollector = new DefaultMetricsCollector();
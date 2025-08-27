/**
 * Request logging middleware for comprehensive HTTP request/response logging
 */

import { Request, Response, NextFunction } from 'express';
import { contextLogger, withRequestContext } from '../utils/logger';
import { metricsCollector } from '../monitoring/MetricsCollector';

export interface RequestLogContext {
  requestId?: string;
  method?: string;
  url?: string;
  userAgent?: string;
  ip?: string;
  contentLength?: number;
  duration?: number;
  statusCode?: number;
  responseSize?: number;
}

/**
 * Middleware to log HTTP requests and responses
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const startTime = Date.now();
  const requestId = req.headers['x-request-id'] as string;

  // Log incoming request
  const requestContext: RequestLogContext = {
    requestId,
    method: req.method,
    url: req.url,
    ...(req.headers['user-agent'] && { userAgent: req.headers['user-agent'] }),
    ip: req.ip || req.connection.remoteAddress || 'unknown',
    ...(req.headers['content-length'] && { contentLength: parseInt(req.headers['content-length']) }),
  };

  contextLogger.info('HTTP request received', requestContext);

  // Capture original response methods
  const originalSend = res.send;
  const originalJson = res.json;
  let responseBody: any;
  let responseSize = 0;

  // Override res.send to capture response
  res.send = function (body: any) {
    responseBody = body;
    responseSize = Buffer.isBuffer(body) ? body.length : Buffer.byteLength(body || '', 'utf8');
    return originalSend.call(this, body);
  };

  // Override res.json to capture response
  res.json = function (body: any) {
    responseBody = body;
    const jsonString = JSON.stringify(body);
    responseSize = Buffer.byteLength(jsonString, 'utf8');
    return originalJson.call(this, body);
  };

  // Log response when request finishes
  res.on('finish', () => {
    const duration = Date.now() - startTime;
    const responseContext: RequestLogContext = {
      ...requestContext,
      duration,
      statusCode: res.statusCode,
      responseSize,
    };

    // Record metrics
    metricsCollector.recordRequest({
      timestamp: startTime,
      method: req.method,
      url: req.url,
      statusCode: res.statusCode,
      responseTime: duration,
      success: res.statusCode < 400,
    });

    // Log based on status code
    if (res.statusCode >= 500) {
      contextLogger.error('HTTP request completed with server error', {
        ...responseContext,
        responseBody: process.env.NODE_ENV === 'development' ? responseBody : undefined,
      });
    } else if (res.statusCode >= 400) {
      contextLogger.warn('HTTP request completed with client error', {
        ...responseContext,
        responseBody: process.env.NODE_ENV === 'development' ? responseBody : undefined,
      });
    } else {
      contextLogger.info('HTTP request completed successfully', responseContext);
    }

    // Log performance metrics for slow requests
    if (duration > 1000) {
      contextLogger.performance('slow_request', duration, {
        method: req.method,
        url: req.url,
        statusCode: res.statusCode,
      });
    }
  });

  // Log if request is aborted
  req.on('aborted', () => {
    const duration = Date.now() - startTime;
    contextLogger.warn('HTTP request aborted', {
      ...requestContext,
      duration,
    });
  });

  // Run the rest of the middleware chain with request context
  withRequestContext(requestId, undefined, () => {
    next();
  });
}

/**
 * Middleware to log webhook-specific events
 */
export function webhookLogger(req: Request, res: Response, next: NextFunction): void {
  const requestId = req.headers['x-request-id'] as string;

  // Log webhook payload (be careful with sensitive data)
  if (req.body) {
    const sanitizedBody = {
      ...req.body,
      // Remove or mask sensitive fields if any
    };

    contextLogger.businessEvent('webhook_received', {
      requestId,
      webhookType: req.path,
      eventId: req.body.event_id,
      invoiceId: req.body.invoice_id,
      eventType: req.body.type,
      payloadSize: JSON.stringify(req.body).length,
    });
  }

  next();
}

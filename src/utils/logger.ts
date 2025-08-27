import winston from 'winston';
import { AsyncLocalStorage } from 'async_hooks';

// Context storage for request correlation
export const contextStorage = new AsyncLocalStorage<{ requestId?: string; userId?: string }>();

// Custom format for structured logging
const structuredFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
  winston.format.errors({ stack: true }),
  winston.format.printf(info => {
    const context = contextStorage.getStore();
    const { timestamp, level, message, ...otherInfo } = info;

    const logEntry = {
      timestamp,
      level,
      message,
      service: 'payment-webhook-system',
      ...(context?.requestId && { requestId: context.requestId }),
      ...(context?.userId && { userId: context.userId }),
      ...otherInfo,
    };

    return JSON.stringify(logEntry);
  }),
);

// Console format for development
const consoleFormat = winston.format.combine(
  winston.format.timestamp({ format: 'HH:mm:ss.SSS' }),
  winston.format.colorize(),
  winston.format.printf(info => {
    const context = contextStorage.getStore();
    const requestId = context?.requestId ? `[${context.requestId.slice(0, 8)}]` : '';
    const meta = Object.keys(info).length > 3 ? JSON.stringify(info, null, 2) : '';

    return `${info.timestamp} ${info.level}: ${requestId} ${info.message} ${meta}`;
  }),
);

// Create logger instance
export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: structuredFormat,
  defaultMeta: { service: 'payment-webhook-system' },
  transports: [
    new winston.transports.Console({
      format: process.env.NODE_ENV === 'production' ? structuredFormat : consoleFormat,
    }),
  ],
});

// Add file transport in production
if (process.env.NODE_ENV === 'production') {
  logger.add(
    new winston.transports.File({
      filename: 'logs/error.log',
      level: 'error',
      format: structuredFormat,
    }),
  );
  logger.add(
    new winston.transports.File({
      filename: 'logs/combined.log',
      format: structuredFormat,
    }),
  );
}

// Enhanced logging interface with context
export interface LogContext {
  requestId?: string;
  userId?: string;
  eventId?: string;
  invoiceId?: string;
  operation?: string;
  duration?: number;
  [key: string]: any;
}

// Enhanced logger with context support
export const contextLogger = {
  debug: (message: string, context?: LogContext) => {
    logger.debug(message, context);
  },

  info: (message: string, context?: LogContext) => {
    logger.info(message, context);
  },

  warn: (message: string, context?: LogContext) => {
    logger.warn(message, context);
  },

  error: (message: string, context?: LogContext) => {
    logger.error(message, context);
  },

  // Business event logging
  businessEvent: (event: string, context?: LogContext) => {
    logger.info(`BUSINESS_EVENT: ${event}`, {
      ...context,
      eventType: 'business',
      businessEvent: event,
    });
  },

  // Performance logging
  performance: (operation: string, duration: number, context?: LogContext) => {
    logger.info(`PERFORMANCE: ${operation}`, {
      ...context,
      eventType: 'performance',
      operation,
      duration,
      durationMs: duration,
    });
  },

  // Security event logging
  security: (event: string, context?: LogContext) => {
    logger.warn(`SECURITY_EVENT: ${event}`, {
      ...context,
      eventType: 'security',
      securityEvent: event,
    });
  },

  // Audit logging
  audit: (action: string, context?: LogContext) => {
    logger.info(`AUDIT: ${action}`, {
      ...context,
      eventType: 'audit',
      auditAction: action,
    });
  },
};

// Helper function to run code with request context
export function withRequestContext<T>(requestId: string, userId: string | undefined, fn: () => T): T {
  const context: { requestId?: string; userId?: string } = { requestId };
  if (userId !== undefined) {
    context.userId = userId;
  }
  return contextStorage.run(context, fn);
}

// Helper function to time operations
export function timeOperation<T>(operation: string, fn: () => Promise<T>, context?: LogContext): Promise<T> {
  const startTime = Date.now();

  return fn().then(
    result => {
      const duration = Date.now() - startTime;
      contextLogger.performance(operation, duration, context);
      return result;
    },
    error => {
      const duration = Date.now() - startTime;
      contextLogger.error(`Operation failed: ${operation}`, {
        ...context,
        duration,
        error: error.message,
        stack: error.stack,
      });
      throw error;
    },
  );
}

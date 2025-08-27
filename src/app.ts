/**
 * Express application setup and configuration
 */

import express, { Application, Request, Response, NextFunction } from 'express';
import { Server } from 'http';
import { Config, databaseConfig } from './config';
import { db } from './database/connection';
import { contextLogger } from './utils/logger';
import {
  requestIdMiddleware,
  requestLogger,
  webhookLogger,
  validateJSON,
  validatePaymentWebhook,
  errorHandler,
  notFoundHandler,
} from './middleware';
import { DefaultWebhookController } from './controllers/WebhookController';
import { DefaultMonitoringController } from './controllers/MonitoringController';
import { DefaultEventQueueService } from './services/EventQueueService';
import { DefaultInvoiceService } from './services/InvoiceService';
import { PostgresEventQueueRepository } from './repositories/EventQueueRepository';
import { PostgresInvoiceRepository } from './repositories/InvoiceRepository';
import { PostgresPaymentEventRepository } from './repositories/PaymentEventRepository';
import { DefaultPaymentService } from './services/PaymentService';
import { EventWorker } from './workers/EventWorker';
import { DefaultEventProcessorRegistry } from './processors/EventProcessor';
import { PaymentEventProcessor } from './processors/PaymentEventProcessor';

/**
 * Application context containing all initialized services
 */
export interface ApplicationContext {
  app: Application;
  server: Server;
  eventWorker: EventWorker;
}

/**
 * Create and configure Express application
 */
export function createApp(config?: Config): Application {
  const app = express();

  // JSON parser (errors handled by custom parser error handler below)
  app.use(express.json({ limit: '1mb' }));

  // Body parser JSON error mapping to INVALID_JSON (must be before requestId & routes)
  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && (err as any).type === 'entity.parse.failed') {
      res.status(400).json({
        error: {
          code: 'INVALID_JSON',
          message: 'Request body must be valid JSON',
        },
        timestamp: new Date().toISOString(),
        request_id: 'unknown',
      });
      return;
    }
    next(err);
  });

  // Basic middleware
  app.use(requestIdMiddleware);
  app.use(requestLogger);

  // Initialize repositories and services
  const eventQueueRepository = new PostgresEventQueueRepository();
  const invoiceRepository = new PostgresInvoiceRepository();
  const paymentEventRepository = new PostgresPaymentEventRepository();

  const eventQueueService = new DefaultEventQueueService(eventQueueRepository);
  const invoiceService = new DefaultInvoiceService(invoiceRepository);

  const webhookController = new DefaultWebhookController(eventQueueService, invoiceService);
  const monitoringController = new DefaultMonitoringController();

  // Health check endpoints
  app.get('/health', async (req, res) => {
    await monitoringController.healthCheck(req, res);
  });

  app.get('/health/live', async (req, res) => {
    await monitoringController.healthCheckLiveness(req, res);
  });

  app.get('/health/ready', async (req, res) => {
    await monitoringController.healthCheckReadiness(req, res);
  });

  // Metrics endpoints
  app.get('/metrics', async (req, res) => {
    await monitoringController.getMetrics(req, res);
  });

  app.post('/metrics/reset', async (req, res) => {
    await monitoringController.resetMetrics(req, res);
  });

  // Webhook routes
  app.post('/webhooks/payments', validateJSON, validatePaymentWebhook, webhookLogger, async (req, res) => {
    await webhookController.handlePaymentWebhook(req, res);
  });

  // 404 handler for unknown routes
  app.use(notFoundHandler);

  // Global error handler (must be last)
  app.use(errorHandler);

  return app;
}

/**
 * Initialize the application with all dependencies
 */
export async function initializeApplication(config: Config): Promise<ApplicationContext> {
  contextLogger.info('Initializing application components', {
    eventType: 'application_init_start',
  });

  try {
    // Initialize database connection
    contextLogger.info('Initializing database connection', {
      host: databaseConfig.host,
      port: databaseConfig.port,
      database: databaseConfig.database,
      eventType: 'database_init_start',
    });

    await db.initialize(databaseConfig);

    contextLogger.info('Database connection initialized successfully', {
      eventType: 'database_init_complete',
    });

    // Create Express application
    const app = createApp(config);

    // Start HTTP server
    const server = app.listen(config.app.port, () => {
      contextLogger.info('HTTP server started', {
        port: config.app.port,
        environment: config.app.environment,
        eventType: 'http_server_start',
      });
    });

    // Initialize event worker for async processing
    contextLogger.info('Initializing event worker', {
      maxConcurrentWorkers: config.eventProcessing.maxConcurrentWorkers,
      pollIntervalMs: config.eventProcessing.pollIntervalMs,
      eventType: 'event_worker_init_start',
    });

    const eventQueueRepository = new PostgresEventQueueRepository();
    const invoiceRepository = new PostgresInvoiceRepository();
    const paymentEventRepository = new PostgresPaymentEventRepository();
    const eventQueueService = new DefaultEventQueueService(eventQueueRepository);

    // Set up event processor registry
    const processorRegistry = new DefaultEventProcessorRegistry();
    const paymentService = new DefaultPaymentService(paymentEventRepository, invoiceRepository);
    const paymentEventProcessor = new PaymentEventProcessor(paymentService);
    processorRegistry.register(paymentEventProcessor);

    const eventWorker = new EventWorker(eventQueueService, processorRegistry, {
      maxConcurrentEvents: config.eventProcessing.maxConcurrentWorkers,
      pollingIntervalMs: config.eventProcessing.pollIntervalMs,
    });

    // Start the event worker after verifying core tables exist (simple readiness guard)
    try {
      await db.query('SELECT 1 FROM schema_migrations LIMIT 1');
      eventWorker.start();
      contextLogger.info('Event worker started successfully', {
        eventType: 'event_worker_init_complete',
      });
    } catch (e) {
      contextLogger.warn('Deferring event worker start until migrations run', {
        error: (e as Error).message,
      });
      // Background check to start later
      (async () => {
        let attempts = 0;
        while (attempts < 30) {
          // ~30 * 2s = 60s max
          try {
            await db.query('SELECT 1 FROM schema_migrations LIMIT 1');
            await eventWorker.start();
            contextLogger.info('Event worker started after deferred migration wait', {
              attempts,
              eventType: 'event_worker_init_complete',
            });
            return;
          } catch {
            attempts++;
            await new Promise(r => setTimeout(r, 2000));
          }
        }
        contextLogger.error('Event worker failed to start after waiting for migrations');
      })();
    }

    contextLogger.info('Application initialization completed', {
      eventType: 'application_init_complete',
    });

    return {
      app,
      server,
      eventWorker,
    };
  } catch (error) {
    contextLogger.error('Application initialization failed', {
      error: (error as Error).message,
      stack: (error as Error).stack,
      eventType: 'application_init_error',
    });
    throw error;
  }
}

/**
 * Gracefully shutdown the application
 */
export async function shutdownApplication(context: ApplicationContext): Promise<void> {
  contextLogger.info('Starting application shutdown', {
    eventType: 'application_shutdown_start',
  });

  const shutdownPromises: Promise<void>[] = [];

  // Stop event worker
  if (context.eventWorker) {
    contextLogger.info('Stopping event worker', {
      eventType: 'event_worker_shutdown_start',
    });

    shutdownPromises.push(
      context.eventWorker.stop().then(() => {
        contextLogger.info('Event worker stopped', {
          eventType: 'event_worker_shutdown_complete',
        });
      }),
    );
  }

  // Close HTTP server
  if (context.server) {
    contextLogger.info('Closing HTTP server', {
      eventType: 'http_server_shutdown_start',
    });

    shutdownPromises.push(
      new Promise<void>((resolve, reject) => {
        context.server.close(error => {
          if (error) {
            contextLogger.error('Error closing HTTP server', {
              error: error.message,
              eventType: 'http_server_shutdown_error',
            });
            reject(error);
          } else {
            contextLogger.info('HTTP server closed', {
              eventType: 'http_server_shutdown_complete',
            });
            resolve();
          }
        });
      }),
    );
  }

  // Close database connection
  shutdownPromises.push(
    db.close().then(() => {
      contextLogger.info('Database connection closed', {
        eventType: 'database_shutdown_complete',
      });
    }),
  );

  // Wait for all shutdown operations to complete
  await Promise.all(shutdownPromises);

  contextLogger.info('Application shutdown completed', {
    eventType: 'application_shutdown_complete',
  });
}

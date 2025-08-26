/**
 * Express application setup and configuration
 */

import express, { Application } from 'express';
import { contextLogger } from './utils/logger';
import { 
  requestIdMiddleware, 
  requestLogger,
  webhookLogger,
  validateJSON, 
  validatePaymentWebhook, 
  errorHandler, 
  notFoundHandler 
} from './middleware';
import { DefaultWebhookController } from './controllers/WebhookController';
import { DefaultMonitoringController } from './controllers/MonitoringController';
import { DefaultEventQueueService } from './services/EventQueueService';
import { DefaultInvoiceService } from './services/InvoiceService';
import { PostgresEventQueueRepository } from './repositories/EventQueueRepository';
import { PostgresInvoiceRepository } from './repositories/InvoiceRepository';

/**
 * Create and configure Express application
 */
export function createApp(): Application {
  const app = express();

  // Basic middleware
  app.use(express.json({ limit: '1mb' }));
  app.use(requestIdMiddleware);
  app.use(requestLogger);

  // Initialize repositories and services
  const eventQueueRepository = new PostgresEventQueueRepository();
  const invoiceRepository = new PostgresInvoiceRepository();
  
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
  app.post('/webhooks/payments', 
    validateJSON,
    validatePaymentWebhook,
    webhookLogger,
    async (req, res) => {
      await webhookController.handlePaymentWebhook(req, res);
    }
  );

  // 404 handler for unknown routes
  app.use(notFoundHandler);

  // Global error handler (must be last)
  app.use(errorHandler);

  return app;
}

/**
 * Start the Express server
 */
export function startServer(port: number = 3000): void {
  const app = createApp();
  
  app.listen(port, () => {
    contextLogger.info('Server started', {
      port,
      environment: process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString()
    });
  });
}
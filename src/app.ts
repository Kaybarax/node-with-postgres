/**
 * Express application setup and configuration
 */

import express, { Application } from 'express';
import { logger } from './utils/logger';
import { 
  requestIdMiddleware, 
  validateJSON, 
  validatePaymentWebhook, 
  errorHandler, 
  notFoundHandler 
} from './middleware';
import { DefaultWebhookController } from './controllers/WebhookController';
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

  // Request logging middleware
  app.use((req, res, next) => {
    const requestId = req.headers['x-request-id'] as string;
    logger.info('Incoming request', {
      requestId,
      method: req.method,
      url: req.url,
      userAgent: req.headers['user-agent'],
      contentType: req.headers['content-type']
    });
    next();
  });

  // Initialize repositories and services
  const eventQueueRepository = new PostgresEventQueueRepository();
  const invoiceRepository = new PostgresInvoiceRepository();
  
  const eventQueueService = new DefaultEventQueueService(eventQueueRepository);
  const invoiceService = new DefaultInvoiceService(invoiceRepository);
  
  const webhookController = new DefaultWebhookController(eventQueueService, invoiceService);

  // Health check endpoint
  app.get('/health', (req, res) => {
    const requestId = req.headers['x-request-id'] as string;
    logger.debug('Health check requested', { requestId });
    
    res.json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      service: 'payment-webhook-system',
      version: '1.0.0'
    });
  });

  // Webhook routes
  app.post('/webhooks/payments', 
    validateJSON,
    validatePaymentWebhook,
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
    logger.info('Server started', {
      port,
      environment: process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString()
    });
  });
}
/**
 * Webhook controller for handling payment events
 */

import { Request, Response } from 'express';
import { EventQueueService } from '../services/EventQueueService';
import { InvoiceService } from '../services/InvoiceService';
import { PaymentWebhookRequest } from '../types/validation';
import { contextLogger, timeOperation } from '../utils/logger';
import { NotFoundError, DatabaseError } from '../types/errors';

export interface WebhookController {
  handlePaymentWebhook(req: Request, res: Response): Promise<void>;
}

export class DefaultWebhookController implements WebhookController {
  constructor(
    private eventQueueService: EventQueueService,
    private invoiceService: InvoiceService
  ) {}

  /**
   * Handle incoming payment webhook requests
   * Requirements: 1.1, 4.1, 4.2
   */
  async handlePaymentWebhook(req: Request, res: Response): Promise<void> {
    const requestId = req.headers['x-request-id'] as string || 'unknown';
    
    try {
      // Request body is already validated by middleware
      const webhookData = req.body as PaymentWebhookRequest;
      
      contextLogger.businessEvent('webhook_processing_started', {
        requestId,
        eventId: webhookData.event_id,
        type: webhookData.type,
        invoiceId: webhookData.invoice_id,
        amountCents: webhookData.amount_cents
      });

      // Verify that the invoice exists before queuing the event
      // This will throw NotFoundError if invoice doesn't exist
      await this.invoiceService.getInvoice(webhookData.invoice_id);

      // Queue the payment event for asynchronous processing
      const queuedEventId = await this.eventQueueService.enqueue(
        'payment_webhook',
        webhookData
      );

      contextLogger.businessEvent('webhook_queued_successfully', {
        requestId,
        eventId: webhookData.event_id,
        queuedEventId,
        invoiceId: webhookData.invoice_id
      });

      // Return 202 Accepted response immediately
      res.status(202).json({
        success: true,
        message: 'Payment event queued for processing',
        event_id: webhookData.event_id,
        queued_event_id: queuedEventId
      });

    } catch (error) {
      contextLogger.error('Error processing payment webhook', {
        requestId,
        error: (error as Error).message,
        stack: (error as Error).stack,
        operation: 'webhook_processing'
      });

      if (error instanceof NotFoundError) {
        res.status(404).json({
          error: {
            code: 'INVOICE_NOT_FOUND',
            message: error.message
          },
          timestamp: new Date().toISOString(),
          request_id: requestId
        });
        return;
      }

      if (error instanceof DatabaseError) {
        res.status(500).json({
          error: {
            code: 'DATABASE_ERROR',
            message: 'A database error occurred while processing the request'
          },
          timestamp: new Date().toISOString(),
          request_id: requestId
        });
        return;
      }

      // Handle unexpected errors
      res.status(500).json({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred while processing the webhook'
        },
        timestamp: new Date().toISOString(),
        request_id: requestId
      });
    }
  }
}
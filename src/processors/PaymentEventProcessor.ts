import { EventProcessor } from './EventProcessor';
import { QueuedEvent } from '../types/models';
import { PaymentWebhookRequest, PaymentWebhookRequestSchema } from '../types/validation';
import { PaymentService } from '../services/PaymentService';
import { ValidationError, ProcessingError } from '../types/errors';
import { logger } from '../utils/logger';

/**
 * Event processor for payment-related events
 * Handles payment_received and payment_refunded events from the queue
 */
export class PaymentEventProcessor extends EventProcessor {
  private static readonly SUPPORTED_EVENT_TYPES = [
  'payment_received',
  'payment_refunded',
  // The webhook ingestion layer enqueues events with a generic 'payment_webhook' type.
  // We treat this as an envelope whose payload.type determines the concrete payment action.
  'payment_webhook'
  ];

  constructor(private paymentService: PaymentService) {
    super();
  }

  /**
   * Process a payment event from the queue
   * Requirements: 1.3, 2.5, 4.3
   */
  async process(event: QueuedEvent): Promise<void> {
    logger.info('Processing payment event', {
      eventId: event.id,
      eventType: event.event_type,
      attempts: event.attempts
    });

    try {
      // The queue may contain a generic 'payment_webhook' event_type that wraps an actual
      // payment event in its payload (with payload.type = payment_received | payment_refunded).
      // If event.event_type is 'payment_webhook', we still accept it and rely on payload.type
      // for concrete processing/validation.
      if (!this.canHandle(event.event_type)) {
        throw new ProcessingError(
          `PaymentEventProcessor cannot handle event type: ${event.event_type}`,
          { eventType: event.event_type, eventId: event.id }
        );
      }

      // Validate and parse the event payload (will read the concrete type from payload.type)
      const paymentRequest = this.validatePayload(event.payload);

      // Process the payment event using the payment service
      await this.paymentService.processPaymentEvent(paymentRequest);

      logger.info('Payment event processed successfully', {
        eventId: event.id,
        paymentEventId: paymentRequest.event_id,
        invoiceId: paymentRequest.invoice_id,
        type: paymentRequest.type,
        amount: paymentRequest.amount_cents
      });

    } catch (error) {
      logger.error('Failed to process payment event', {
        eventId: event.id,
        eventType: event.event_type,
        attempts: event.attempts,
        error: (error as Error).message,
        stack: (error as Error).stack
      });

      // Re-throw the error so the event worker can handle retry logic
      throw error;
    }
  }

  /**
   * Check if this processor can handle the given event type
   * Requirements: 4.3
   */
  canHandle(eventType: string): boolean {
    return PaymentEventProcessor.SUPPORTED_EVENT_TYPES.includes(eventType);
  }

  /**
   * Get the name of this processor
   */
  getName(): string {
    return 'PaymentEventProcessor';
  }

  /**
   * Validate and parse the event payload as a PaymentWebhookRequest
   * Requirements: 1.3
   */
  private validatePayload(payload: object): PaymentWebhookRequest {
    try {
      // Use Zod schema to validate the payload structure
      const validatedPayload = PaymentWebhookRequestSchema.parse(payload);
      
      logger.debug('Event payload validated successfully', {
        eventId: validatedPayload.event_id,
        type: validatedPayload.type,
        invoiceId: validatedPayload.invoice_id
      });

      return validatedPayload;
    } catch (error) {
      logger.error('Event payload validation failed', {
        payload,
        error: (error as Error).message
      });

      throw new ValidationError(
        `Invalid payment event payload: ${(error as Error).message}`,
        { payload }
      );
    }
  }
}
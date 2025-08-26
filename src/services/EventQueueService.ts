import { QueuedEvent } from '../types/models';
import { EventQueueRepository } from '../repositories/EventQueueRepository';
import { DatabaseError } from '../types/errors';
import { logger } from '../utils/logger';

export interface EventQueueService {
  enqueue(eventType: string, payload: object): Promise<string>;
  dequeue(): Promise<QueuedEvent | null>;
  markCompleted(eventId: string): Promise<void>;
  markFailed(eventId: string, errorMessage: string): Promise<void>;
  processWithRetry<T>(
    eventId: string,
    processor: () => Promise<T>,
    maxRetries?: number
  ): Promise<T>;
}

export class DefaultEventQueueService implements EventQueueService {
  constructor(private eventQueueRepository: EventQueueRepository) {}

  /**
   * Add an event to the queue for asynchronous processing
   * Requirements: 4.1, 4.2
   */
  async enqueue(eventType: string, payload: object): Promise<string> {
    try {
      logger.info('Enqueueing event', {
        eventType,
        payloadKeys: Object.keys(payload)
      });

      const eventId = await this.eventQueueRepository.enqueue(eventType, payload);

      logger.info('Event successfully enqueued', {
        eventId,
        eventType
      });

      return eventId;
    } catch (error) {
      logger.error('Failed to enqueue event', {
        eventType,
        error: (error as Error).message
      });
      throw error;
    }
  }

  /**
   * Dequeue the next available event for processing
   * Requirements: 4.1, 4.2
   */
  async dequeue(): Promise<QueuedEvent | null> {
    try {
      const event = await this.eventQueueRepository.dequeue();

      if (event) {
        logger.info('Event dequeued for processing', {
          eventId: event.id,
          eventType: event.event_type,
          attempts: event.attempts
        });
      } else {
        logger.debug('No events available in queue');
      }

      return event;
    } catch (error) {
      logger.error('Failed to dequeue event', {
        error: (error as Error).message
      });
      throw error;
    }
  }

  /**
   * Mark an event as successfully completed
   * Requirements: 4.5
   */
  async markCompleted(eventId: string): Promise<void> {
    try {
      await this.eventQueueRepository.markCompleted(eventId);

      logger.info('Event marked as completed', { eventId });
    } catch (error) {
      logger.error('Failed to mark event as completed', {
        eventId,
        error: (error as Error).message
      });
      throw error;
    }
  }

  /**
   * Mark an event as failed with retry logic and exponential backoff
   * Requirements: 4.4, 4.5
   */
  async markFailed(eventId: string, errorMessage: string): Promise<void> {
    try {
      await this.eventQueueRepository.markFailed(eventId, errorMessage);

      logger.info('Event marked as failed', {
        eventId,
        errorMessage: errorMessage.substring(0, 200) // Truncate long error messages
      });
    } catch (error) {
      logger.error('Failed to mark event as failed', {
        eventId,
        originalError: errorMessage,
        markFailedError: (error as Error).message
      });
      throw error;
    }
  }

  /**
   * Process an event with automatic retry logic and exponential backoff
   * Requirements: 4.4, 4.5
   */
  async processWithRetry<T>(
    eventId: string,
    processor: () => Promise<T>,
    maxRetries: number = 3
  ): Promise<T> {
    let lastError: Error | null = null;
    let attempt = 0;

    while (attempt < maxRetries) {
      try {
        logger.debug('Processing event', {
          eventId,
          attempt: attempt + 1,
          maxRetries
        });

        const result = await processor();

        // Mark as completed on success
        await this.markCompleted(eventId);

        logger.info('Event processed successfully', {
          eventId,
          attempt: attempt + 1
        });

        return result;
      } catch (error) {
        lastError = error as Error;
        attempt++;

        logger.warn('Event processing failed', {
          eventId,
          attempt,
          maxRetries,
          error: lastError.message
        });

        if (attempt >= maxRetries) {
          // Mark as permanently failed
          await this.markFailed(eventId, lastError.message);
          break;
        } else {
          // Mark as failed for retry
          await this.markFailed(eventId, lastError.message);
          
          // Calculate exponential backoff delay
          const delayMs = Math.pow(2, attempt) * 1000;
          
          logger.info('Retrying event processing', {
            eventId,
            nextAttempt: attempt + 1,
            delayMs
          });

          // Wait before retry
          await new Promise(resolve => setTimeout(resolve, delayMs));
        }
      }
    }

    // If we get here, all retries failed
    const finalError = new DatabaseError(
      `Event processing failed after ${maxRetries} attempts: ${lastError?.message}`,
      { eventId, attempts: maxRetries }
    );

    logger.error('Event processing permanently failed', {
      eventId,
      maxRetries,
      finalError: finalError.message
    });

    throw finalError;
  }

  /**
   * Get queue statistics for monitoring
   */
  async getQueueStats(): Promise<{
    pending: number;
    processing: number;
    failed: number;
    completed: number;
  }> {
    try {
      // Check if the repository has getQueueStats method
      if ('getQueueStats' in this.eventQueueRepository) {
        return await (this.eventQueueRepository as any).getQueueStats();
      }
      
      // Fallback implementation
      throw new Error('Queue statistics not available');
    } catch (error) {
      logger.error('Failed to get queue statistics', {
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to get queue statistics: ${(error as Error).message}`);
    }
  }

  /**
   * Clean up old completed events
   */
  async cleanupCompletedEvents(olderThanDays: number = 7): Promise<number> {
    try {
      // Check if the repository has cleanupCompletedEvents method
      if ('cleanupCompletedEvents' in this.eventQueueRepository) {
        const deletedCount = await (this.eventQueueRepository as any).cleanupCompletedEvents(olderThanDays);
        
        logger.info('Completed events cleanup finished', {
          deletedCount,
          olderThanDays
        });
        
        return deletedCount;
      }
      
      // Fallback implementation
      throw new Error('Event cleanup not available');
    } catch (error) {
      logger.error('Failed to cleanup completed events', {
        olderThanDays,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to cleanup completed events: ${(error as Error).message}`, {
        olderThanDays
      });
    }
  }
}
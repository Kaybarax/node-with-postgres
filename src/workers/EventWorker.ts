import { EventQueueService } from '../services/EventQueueService';
import { EventProcessorRegistry } from '../processors/EventProcessor';
import { QueuedEvent } from '../types/models';
import { ProcessingError } from '../types/errors';
import { logger } from '../utils/logger';

export interface EventWorkerConfig {
  /** Polling interval in milliseconds */
  pollingIntervalMs: number;
  /** Maximum number of concurrent events to process */
  maxConcurrentEvents: number;
  /** Whether the worker should stop on unhandled errors */
  stopOnError: boolean;
  /** Maximum number of processing errors before stopping */
  maxErrors: number;
}

export interface EventWorkerStats {
  isRunning: boolean;
  processedEvents: number;
  failedEvents: number;
  currentlyProcessing: number;
  errors: number;
  startTime?: Date;
  lastProcessedAt?: Date;
}

/**
 * Event worker that polls the queue and processes events using registered processors
 * Requirements: 4.3, 4.4
 */
export class EventWorker {
  private isRunning = false;
  private shouldStop = false;
  private processingPromises = new Set<Promise<void>>();
  private stats: EventWorkerStats = {
    isRunning: false,
    processedEvents: 0,
    failedEvents: 0,
    currentlyProcessing: 0,
    errors: 0
  };

  private readonly config: EventWorkerConfig = {
    pollingIntervalMs: 1000,
    maxConcurrentEvents: 5,
    stopOnError: false,
    maxErrors: 10
  };

  constructor(
    private eventQueueService: EventQueueService,
    private processorRegistry: EventProcessorRegistry,
    config?: Partial<EventWorkerConfig>
  ) {
    this.config = { ...this.config, ...config };
  }

  /**
   * Start the event worker
   * Requirements: 4.3
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      logger.warn('Event worker is already running');
      return;
    }

    logger.info('Starting event worker', {
      config: this.config
    });

    this.isRunning = true;
    this.shouldStop = false;
    this.stats = {
      isRunning: true,
      processedEvents: 0,
      failedEvents: 0,
      currentlyProcessing: 0,
      errors: 0,
      startTime: new Date()
    };

    // Start the main processing loop
    this.processLoop().catch(error => {
      logger.error('Event worker main loop failed', {
        error: (error as Error).message,
        stack: (error as Error).stack
      });
      this.stats.errors++;
      
      if (this.config.stopOnError) {
        this.stop();
      }
    });
  }

  /**
   * Stop the event worker gracefully
   * Requirements: 4.3
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      logger.warn('Event worker is not running');
      return;
    }

    logger.info('Stopping event worker gracefully');
    
    this.shouldStop = true;

    // Wait for all currently processing events to complete
    if (this.processingPromises.size > 0) {
      logger.info('Waiting for processing events to complete', {
        processingCount: this.processingPromises.size
      });
      
      await Promise.allSettled(this.processingPromises);
    }

    this.isRunning = false;
    this.stats.isRunning = false;
    
    logger.info('Event worker stopped', {
      finalStats: this.getStats()
    });
  }

  /**
   * Get current worker statistics
   */
  getStats(): EventWorkerStats {
    return { ...this.stats };
  }

  /**
   * Check if the worker is currently running
   */
  isWorkerRunning(): boolean {
    return this.isRunning;
  }

  /**
   * Main processing loop that polls for events and processes them
   * Requirements: 4.3, 4.4
   */
  private async processLoop(): Promise<void> {
    while (!this.shouldStop) {
      try {
        // Check if we've hit the error limit
        if (this.stats.errors >= this.config.maxErrors) {
          logger.error('Maximum error count reached, stopping worker', {
            errors: this.stats.errors,
            maxErrors: this.config.maxErrors
          });
          break;
        }

        // Check if we can process more events concurrently
        if (this.processingPromises.size >= this.config.maxConcurrentEvents) {
          logger.debug('Maximum concurrent events reached, waiting', {
            currentlyProcessing: this.processingPromises.size,
            maxConcurrent: this.config.maxConcurrentEvents
          });
          
          await this.waitForProcessingSlot();
          continue;
        }

        // Try to dequeue an event
        const event = await this.eventQueueService.dequeue();
        
        if (!event) {
          // No events available, wait before polling again
          await this.sleep(this.config.pollingIntervalMs);
          continue;
        }

        // Process the event concurrently
        const processingPromise = this.processEvent(event);
        this.processingPromises.add(processingPromise);

        // Clean up the promise when it completes
        processingPromise.finally(() => {
          this.processingPromises.delete(processingPromise);
        });

      } catch (error) {
        logger.error('Error in event worker processing loop', {
          error: (error as Error).message,
          stack: (error as Error).stack
        });
        
        this.stats.errors++;
        
        if (this.config.stopOnError) {
          break;
        }

        // Wait before retrying to avoid tight error loops
        await this.sleep(this.config.pollingIntervalMs);
      }
    }

    this.isRunning = false;
    this.stats.isRunning = false;
  }

  /**
   * Process a single event using the appropriate processor
   * Requirements: 4.3, 4.4
   */
  private async processEvent(event: QueuedEvent): Promise<void> {
    this.stats.currentlyProcessing++;
    
    const startTime = Date.now();
    
    logger.info('Processing event', {
      eventId: event.id,
      eventType: event.event_type,
      attempts: event.attempts
    });

    try {
      // Find a processor that can handle this event type
      const processor = this.processorRegistry.findProcessor(event.event_type);
      
      if (!processor) {
        throw new ProcessingError(
          `No processor found for event type: ${event.event_type}`,
          { eventType: event.event_type, eventId: event.id }
        );
      }

      // Process the event
      await processor.process(event);

      // Mark as completed
      await this.eventQueueService.markCompleted(event.id);

      const processingTime = Date.now() - startTime;
      this.stats.processedEvents++;
      this.stats.lastProcessedAt = new Date();

      logger.info('Event processed successfully', {
        eventId: event.id,
        eventType: event.event_type,
        processorName: processor.getName(),
        processingTimeMs: processingTime
      });

    } catch (error) {
      const processingTime = Date.now() - startTime;
      this.stats.failedEvents++;

      logger.error('Event processing failed', {
        eventId: event.id,
        eventType: event.event_type,
        attempts: event.attempts,
        processingTimeMs: processingTime,
        error: (error as Error).message,
        stack: (error as Error).stack
      });

      try {
        // Mark as failed (this will handle retry logic in the repository)
        await this.eventQueueService.markFailed(event.id, (error as Error).message);
      } catch (markFailedError) {
        logger.error('Failed to mark event as failed', {
          eventId: event.id,
          originalError: (error as Error).message,
          markFailedError: (markFailedError as Error).message
        });
        this.stats.errors++;
      }
    } finally {
      this.stats.currentlyProcessing--;
    }
  }

  /**
   * Wait for a processing slot to become available
   */
  private async waitForProcessingSlot(): Promise<void> {
    if (this.processingPromises.size === 0) {
      return;
    }

    // Wait for at least one promise to complete
    await Promise.race(this.processingPromises);
  }

  /**
   * Sleep for the specified number of milliseconds
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
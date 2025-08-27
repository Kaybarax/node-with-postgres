import { QueuedEvent } from '../types/models';

/**
 * Abstract base class for event processors
 * Defines the contract for processing different types of events from the queue
 */
export abstract class EventProcessor {
  /**
   * Process a queued event
   * @param event The event to process
   * @throws Error if processing fails
   */
  abstract process(event: QueuedEvent): Promise<void>;

  /**
   * Determine if this processor can handle the given event type
   * @param eventType The type of event to check
   * @returns true if this processor can handle the event type
   */
  abstract canHandle(eventType: string): boolean;

  /**
   * Get the name of this processor for logging and identification
   * @returns The processor name
   */
  abstract getName(): string;
}

/**
 * Interface for event processor registration and discovery
 */
export interface EventProcessorRegistry {
  /**
   * Register an event processor
   * @param processor The processor to register
   */
  register(processor: EventProcessor): void;

  /**
   * Find a processor that can handle the given event type
   * @param eventType The type of event to find a processor for
   * @returns The processor that can handle the event, or null if none found
   */
  findProcessor(eventType: string): EventProcessor | null;

  /**
   * Get all registered processors
   * @returns Array of all registered processors
   */
  getAllProcessors(): EventProcessor[];

  /**
   * Unregister a processor
   * @param processor The processor to unregister
   */
  unregister(processor: EventProcessor): void;
}

/**
 * Default implementation of EventProcessorRegistry
 */
export class DefaultEventProcessorRegistry implements EventProcessorRegistry {
  private processors: EventProcessor[] = [];

  register(processor: EventProcessor): void {
    // Prevent duplicate registration
    if (!this.processors.includes(processor)) {
      this.processors.push(processor);
    }
  }

  findProcessor(eventType: string): EventProcessor | null {
    return this.processors.find(processor => processor.canHandle(eventType)) || null;
  }

  getAllProcessors(): EventProcessor[] {
    return [...this.processors];
  }

  unregister(processor: EventProcessor): void {
    const index = this.processors.indexOf(processor);
    if (index !== -1) {
      this.processors.splice(index, 1);
    }
  }
}

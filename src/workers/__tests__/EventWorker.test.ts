import { EventWorker, EventWorkerConfig } from '../EventWorker';
import { EventQueueService } from '../../services/EventQueueService';
import { EventProcessorRegistry, EventProcessor } from '../../processors/EventProcessor';
import { QueuedEvent } from '../../types/models';
import { ProcessingError } from '../../types/errors';

// Mock the logger
jest.mock('../../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn()
  }
}));

// Mock processor for testing
class MockProcessor extends EventProcessor {
  public processCallCount = 0;
  public shouldThrowError = false;
  public processingDelay = 0;

  constructor(private supportedTypes: string[], private name: string = 'MockProcessor') {
    super();
  }

  async process(event: QueuedEvent): Promise<void> {
    this.processCallCount++;
    
    if (this.processingDelay > 0) {
      await new Promise(resolve => setTimeout(resolve, this.processingDelay));
    }
    
    if (this.shouldThrowError) {
      throw new Error('Mock processing error');
    }
  }

  canHandle(eventType: string): boolean {
    return this.supportedTypes.includes(eventType);
  }

  getName(): string {
    return this.name;
  }
}

describe('EventWorker', () => {
  let worker: EventWorker;
  let mockQueueService: jest.Mocked<EventQueueService>;
  let mockRegistry: jest.Mocked<EventProcessorRegistry>;
  let mockProcessor: MockProcessor;
  let mockEvent: QueuedEvent;

  beforeEach(() => {
    // Create mocks
    mockQueueService = {
      enqueue: jest.fn(),
      dequeue: jest.fn(),
      markCompleted: jest.fn(),
      markFailed: jest.fn(),
      processWithRetry: jest.fn()
    };

    mockRegistry = {
      register: jest.fn(),
      findProcessor: jest.fn(),
      getAllProcessors: jest.fn(),
      unregister: jest.fn()
    };

    mockProcessor = new MockProcessor(['payment_received']);
    mockRegistry.findProcessor.mockReturnValue(mockProcessor);

    // Create test event
    mockEvent = {
      id: 'event-1',
      event_type: 'payment_received',
      payload: { invoice_id: 'inv-1', amount_cents: 1000 },
      status: 'pending',
      attempts: 0,
      max_attempts: 3,
      created_at: new Date(),
      updated_at: new Date()
    };

    // Create worker with fast polling for tests
    const config: Partial<EventWorkerConfig> = {
      pollingIntervalMs: 10,
      maxConcurrentEvents: 2,
      stopOnError: false,
      maxErrors: 5
    };

    worker = new EventWorker(mockQueueService, mockRegistry, config);
  });

  afterEach(async () => {
    if (worker.isWorkerRunning()) {
      await worker.stop();
    }
    jest.clearAllMocks();
  });

  describe('start and stop', () => {
    it('should start the worker successfully', async () => {
      mockQueueService.dequeue.mockResolvedValue(null); // No events available

      await worker.start();
      
      expect(worker.isWorkerRunning()).toBe(true);
      expect(worker.getStats().isRunning).toBe(true);
      expect(worker.getStats().startTime).toBeDefined();

      await worker.stop();
    });

    it('should not start if already running', async () => {
      mockQueueService.dequeue.mockResolvedValue(null);

      await worker.start();
      expect(worker.isWorkerRunning()).toBe(true);

      // Try to start again
      await worker.start();
      expect(worker.isWorkerRunning()).toBe(true);

      await worker.stop();
    });

    it('should stop gracefully', async () => {
      mockQueueService.dequeue.mockResolvedValue(null);

      await worker.start();
      expect(worker.isWorkerRunning()).toBe(true);

      await worker.stop();
      expect(worker.isWorkerRunning()).toBe(false);
      expect(worker.getStats().isRunning).toBe(false);
    });

    it('should not stop if not running', async () => {
      expect(worker.isWorkerRunning()).toBe(false);
      
      await worker.stop();
      expect(worker.isWorkerRunning()).toBe(false);
    });
  });

  describe('event processing', () => {
    it('should process events successfully', async () => {
      mockQueueService.dequeue
        .mockResolvedValueOnce(mockEvent)
        .mockResolvedValue(null); // No more events
      mockQueueService.markCompleted.mockResolvedValue();

      await worker.start();
      
      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 50));
      
      await worker.stop();

      expect(mockProcessor.processCallCount).toBe(1);
      expect(mockQueueService.markCompleted).toHaveBeenCalledWith('event-1');
      expect(worker.getStats().processedEvents).toBe(1);
      expect(worker.getStats().failedEvents).toBe(0);
    });

    it('should handle events with no available processor', async () => {
      const unknownEvent = { ...mockEvent, event_type: 'unknown_event' };
      mockQueueService.dequeue
        .mockResolvedValueOnce(unknownEvent)
        .mockResolvedValue(null);
      mockRegistry.findProcessor.mockReturnValue(null);
      mockQueueService.markFailed.mockResolvedValue();

      await worker.start();
      
      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 50));
      
      await worker.stop();

      expect(mockProcessor.processCallCount).toBe(0);
      expect(mockQueueService.markFailed).toHaveBeenCalledWith(
        'event-1',
        expect.stringContaining('No processor found for event type: unknown_event')
      );
      expect(worker.getStats().failedEvents).toBe(1);
    });

    it('should handle processor errors', async () => {
      mockProcessor.shouldThrowError = true;
      mockQueueService.dequeue
        .mockResolvedValueOnce(mockEvent)
        .mockResolvedValue(null);
      mockQueueService.markFailed.mockResolvedValue();

      await worker.start();
      
      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 50));
      
      await worker.stop();

      expect(mockProcessor.processCallCount).toBe(1);
      expect(mockQueueService.markFailed).toHaveBeenCalledWith(
        'event-1',
        'Mock processing error'
      );
      expect(worker.getStats().failedEvents).toBe(1);
    });

    it('should process multiple events concurrently', async () => {
      const event2 = { ...mockEvent, id: 'event-2' };
      mockProcessor.processingDelay = 30; // Add delay to simulate concurrent processing
      
      mockQueueService.dequeue
        .mockResolvedValueOnce(mockEvent)
        .mockResolvedValueOnce(event2)
        .mockResolvedValue(null);
      mockQueueService.markCompleted.mockResolvedValue();

      await worker.start();
      
      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 100));
      
      await worker.stop();

      expect(mockProcessor.processCallCount).toBe(2);
      expect(mockQueueService.markCompleted).toHaveBeenCalledTimes(2);
      expect(worker.getStats().processedEvents).toBe(2);
    });

    it('should respect maxConcurrentEvents limit', async () => {
      // Create worker with maxConcurrentEvents = 1
      const limitedWorker = new EventWorker(mockQueueService, mockRegistry, {
        pollingIntervalMs: 10,
        maxConcurrentEvents: 1
      });

      const event2 = { ...mockEvent, id: 'event-2' };
      mockProcessor.processingDelay = 50; // Add delay to test concurrency limit
      
      mockQueueService.dequeue
        .mockResolvedValueOnce(mockEvent)
        .mockResolvedValueOnce(event2)
        .mockResolvedValue(null);
      mockQueueService.markCompleted.mockResolvedValue();

      await limitedWorker.start();
      
      // Wait a short time and check that only one event is being processed
      await new Promise(resolve => setTimeout(resolve, 25));
      expect(limitedWorker.getStats().currentlyProcessing).toBeLessThanOrEqual(1);
      
      // Wait for all processing to complete
      await new Promise(resolve => setTimeout(resolve, 100));
      
      await limitedWorker.stop();

      expect(mockProcessor.processCallCount).toBe(2);
      expect(limitedWorker.getStats().processedEvents).toBe(2);
    });
  });

  describe('error handling', () => {
    it('should handle dequeue errors gracefully', async () => {
      mockQueueService.dequeue.mockRejectedValue(new Error('Database connection failed'));

      await worker.start();
      
      // Wait for error handling
      await new Promise(resolve => setTimeout(resolve, 50));
      
      await worker.stop();

      expect(worker.getStats().errors).toBeGreaterThan(0);
    });

    it('should stop on max errors when configured', async () => {
      const errorWorker = new EventWorker(mockQueueService, mockRegistry, {
        pollingIntervalMs: 10,
        maxErrors: 2,
        stopOnError: false
      });

      mockQueueService.dequeue.mockRejectedValue(new Error('Persistent error'));

      await errorWorker.start();
      
      // Wait for errors to accumulate
      await new Promise(resolve => setTimeout(resolve, 100));

      expect(errorWorker.getStats().errors).toBeGreaterThanOrEqual(2);
      expect(errorWorker.isWorkerRunning()).toBe(false);
    });

    it('should handle markCompleted errors', async () => {
      mockQueueService.dequeue
        .mockResolvedValueOnce(mockEvent)
        .mockResolvedValue(null);
      mockQueueService.markCompleted.mockRejectedValue(new Error('Mark completed failed'));

      await worker.start();
      
      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 50));
      
      await worker.stop();

      expect(mockProcessor.processCallCount).toBe(1);
      expect(worker.getStats().processedEvents).toBe(0); // Should not increment on markCompleted failure
    });

    it('should handle markFailed errors', async () => {
      mockProcessor.shouldThrowError = true;
      mockQueueService.dequeue
        .mockResolvedValueOnce(mockEvent)
        .mockResolvedValue(null);
      mockQueueService.markFailed.mockRejectedValue(new Error('Mark failed failed'));

      await worker.start();
      
      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 50));
      
      await worker.stop();

      expect(mockProcessor.processCallCount).toBe(1);
      expect(worker.getStats().failedEvents).toBe(1);
      expect(worker.getStats().errors).toBeGreaterThan(0); // Should increment errors for markFailed failure
    });
  });

  describe('statistics', () => {
    it('should track processing statistics correctly', async () => {
      const event2 = { ...mockEvent, id: 'event-2' };
      mockProcessor.shouldThrowError = false;
      
      mockQueueService.dequeue
        .mockResolvedValueOnce(mockEvent)
        .mockResolvedValueOnce(event2)
        .mockResolvedValue(null);
      mockQueueService.markCompleted.mockResolvedValue();

      await worker.start();
      
      const initialStats = worker.getStats();
      expect(initialStats.processedEvents).toBe(0);
      expect(initialStats.isRunning).toBe(true);
      expect(initialStats.startTime).toBeDefined();
      
      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 50));
      
      const finalStats = worker.getStats();
      expect(finalStats.processedEvents).toBe(2);
      expect(finalStats.failedEvents).toBe(0);
      expect(finalStats.lastProcessedAt).toBeDefined();
      
      await worker.stop();
    });

    it('should return a copy of stats to prevent mutation', () => {
      const stats1 = worker.getStats();
      const stats2 = worker.getStats();
      
      expect(stats1).not.toBe(stats2); // Different objects
      expect(stats1).toEqual(stats2); // Same content
    });
  });
});
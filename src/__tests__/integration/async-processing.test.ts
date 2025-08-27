/**
 * Integration tests for async processing
 * Tests event queue processing, retry logic, and concurrent processing
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5
 */

import { EventWorker, EventWorkerConfig } from '../../workers/EventWorker';
import { DefaultEventProcessorRegistry } from '../../processors/EventProcessor';
import { PaymentEventProcessor } from '../../processors/PaymentEventProcessor';
import { DefaultEventQueueService } from '../../services/EventQueueService';
import { DefaultPaymentService } from '../../services/PaymentService';
import { PostgresEventQueueRepository } from '../../repositories/EventQueueRepository';
import { PostgresPaymentEventRepository } from '../../repositories/PaymentEventRepository';
import { PostgresInvoiceRepository } from '../../repositories/InvoiceRepository';
import { setupTestDatabase, teardownTestDatabase, createTestFixtures } from '../../database/test-setup';
import { db } from '../../database/connection';
import { PaymentWebhookRequest } from '../../types/validation';
import { QueuedEvent } from '../../types/models';

// Increase timeout for long-running backoff / concurrency tests
jest.setTimeout(30000);

describe('Async Processing Integration Tests', () => {
  let eventQueueService: DefaultEventQueueService;
  let paymentService: DefaultPaymentService;
  let processorRegistry: DefaultEventProcessorRegistry;
  let eventWorker: EventWorker;
  let testInvoiceId: string;

  beforeAll(async () => {
    await setupTestDatabase();
    
    // Initialize repositories and services
    const eventQueueRepository = new PostgresEventQueueRepository();
    const paymentEventRepository = new PostgresPaymentEventRepository();
    const invoiceRepository = new PostgresInvoiceRepository();
    
    eventQueueService = new DefaultEventQueueService(eventQueueRepository);
    paymentService = new DefaultPaymentService(paymentEventRepository, invoiceRepository);
    
    // Set up processor registry
    processorRegistry = new DefaultEventProcessorRegistry();
    const paymentProcessor = new PaymentEventProcessor(paymentService);
    processorRegistry.register(paymentProcessor);
  });

  afterAll(async () => {
    if (eventWorker && eventWorker.isWorkerRunning()) {
      await eventWorker.stop();
    }
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    // Clean data before each test
    await db.query('TRUNCATE TABLE payment_events CASCADE');
    await db.query('TRUNCATE TABLE event_queue CASCADE');
    await db.query('TRUNCATE TABLE invoices CASCADE');
    
    // Create fresh test fixtures
    const fixtures = await createTestFixtures();
    testInvoiceId = fixtures.invoiceId;

    // Stop any running worker
    if (eventWorker && eventWorker.isWorkerRunning()) {
      await eventWorker.stop();
    }
  });

  describe('Event Queue Processing', () => {
    it('should process events from queue with single worker', async () => {
      // Requirement 4.1: Queue events for asynchronous processing
      // Requirement 4.3: Use actor pattern for concurrent processing
      
      const webhookPayload: PaymentWebhookRequest = {
        event_id: `queue-test-${Date.now()}`,
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      // Enqueue the event
      const queuedEventId = await eventQueueService.enqueue('payment_webhook', webhookPayload);
      expect(queuedEventId).toBeDefined();

      // Verify event is in queue
      const queueStats = await eventQueueService.getQueueStats();
      expect(queueStats.pending).toBe(1);

      // Create and start worker
      const workerConfig: Partial<EventWorkerConfig> = {
        pollingIntervalMs: 100,
        maxConcurrentEvents: 1,
        stopOnError: false
      };
      
      eventWorker = new EventWorker(eventQueueService, processorRegistry, workerConfig);
      await eventWorker.start();

      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 500));

      // Verify event was processed
      const finalStats = await eventQueueService.getQueueStats();
      expect(finalStats.pending).toBe(0);
      expect(finalStats.completed).toBe(1);

      // Verify payment event was created
      const paymentResult = await db.query(
        'SELECT * FROM payment_events WHERE event_id = $1',
        [webhookPayload.event_id]
      );
      expect(paymentResult.rows).toHaveLength(1);
      expect(paymentResult.rows[0]).toMatchObject({
        event_id: webhookPayload.event_id,
        type: webhookPayload.type,
        invoice_id: testInvoiceId,
        amount_cents: webhookPayload.amount_cents
      });

      // Verify invoice status was updated
      const invoiceResult = await db.query(
        'SELECT status FROM invoices WHERE id = $1',
        [testInvoiceId]
      );
      expect(invoiceResult.rows[0].status).toBe('partially_paid');

      await eventWorker.stop();
    });

    it('should handle multiple workers processing events concurrently', async () => {
      // Requirement 4.3: Concurrent processing with multiple workers
      
      const numEvents = 5;
      const webhookPayloads: PaymentWebhookRequest[] = [];

      // Create multiple invoices and events
      for (let i = 0; i < numEvents; i++) {
        const invoiceResult = await db.query(`
          INSERT INTO invoices (amount_cents, status)
          VALUES (10000, 'sent')
          RETURNING id
        `);
        const invoiceId = invoiceResult.rows[0].id;

        const payload: PaymentWebhookRequest = {
          event_id: `concurrent-${i}-${Date.now()}`,
          type: 'payment_received',
          invoice_id: invoiceId,
          amount_cents: 3000
        };
        
        webhookPayloads.push(payload);
        await eventQueueService.enqueue('payment_webhook', payload);
      }

      // Verify all events are queued
      const initialStats = await eventQueueService.getQueueStats();
      expect(initialStats.pending).toBe(numEvents);

      // Create worker with higher concurrency
      const workerConfig: Partial<EventWorkerConfig> = {
        pollingIntervalMs: 50,
        maxConcurrentEvents: 3,
        stopOnError: false
      };
      
      eventWorker = new EventWorker(eventQueueService, processorRegistry, workerConfig);
      await eventWorker.start();

      // Wait for all events to be processed
      let processed = false;
      let attempts = 0;
      const maxAttempts = 20;

      while (!processed && attempts < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 200));
        const stats = await eventQueueService.getQueueStats();
        processed = stats.pending === 0 && stats.completed === numEvents;
        attempts++;
      }

      expect(processed).toBe(true);

      // Verify all payment events were created
      const paymentResult = await db.query(
        'SELECT COUNT(*) as count FROM payment_events WHERE event_id LIKE $1',
        ['concurrent-%']
      );
      expect(parseInt(paymentResult.rows[0].count)).toBe(numEvents);

      // Verify all invoices were updated
      const invoiceResult = await db.query(
        'SELECT COUNT(*) as count FROM invoices WHERE status = $1',
        ['partially_paid']
      );
      expect(parseInt(invoiceResult.rows[0].count)).toBe(numEvents);

      await eventWorker.stop();
    });

    it('should prevent concurrent processing of same event with database locking', async () => {
      // Requirement 4.3: Database-level locking for concurrent queue processing
      
      const webhookPayload: PaymentWebhookRequest = {
        event_id: `locking-test-${Date.now()}`,
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      await eventQueueService.enqueue('payment_webhook', webhookPayload);

      // Try to dequeue the same event from multiple "workers" simultaneously
      const dequeuePromises = [
        eventQueueService.dequeue(),
        eventQueueService.dequeue(),
        eventQueueService.dequeue()
      ];

      const results = await Promise.all(dequeuePromises);
      
      // Only one should get the event, others should get null
      const nonNullResults = results.filter(result => result !== null);
      expect(nonNullResults).toHaveLength(1);
      
      const event = nonNullResults[0] as QueuedEvent;
      expect(event.status).toBe('processing');
      expect(event.payload).toEqual(webhookPayload);

      // Mark the event as completed
      await eventQueueService.markCompleted(event.id);
    });
  });

  describe('Retry Logic and Failure Handling', () => {
    it('should retry failed events with exponential backoff', async () => {
      // Requirement 4.4: Retry logic with exponential backoff
      // Requirement 4.5: Remove successful events from queue
      
      // Create a processor that fails the first few times
      let attemptCount = 0;
      const failingProcessor = {
        process: async (event: QueuedEvent) => {
          attemptCount++;
          if (attemptCount <= 2) {
            throw new Error(`Simulated failure attempt ${attemptCount}`);
          }
          // Succeed on third attempt
          return;
        },
        canHandle: (eventType: string) => eventType === 'failing_event',
        getName: () => 'FailingProcessor'
      };

      processorRegistry.register(failingProcessor);

      // Enqueue a failing event
      const eventId = await eventQueueService.enqueue('failing_event', { test: 'data' });

      // Create worker
      const workerConfig: Partial<EventWorkerConfig> = {
        pollingIntervalMs: 100,
        maxConcurrentEvents: 1,
        stopOnError: false
      };
      
      eventWorker = new EventWorker(eventQueueService, processorRegistry, workerConfig);
      await eventWorker.start();

      // Wait for retries to complete
      await new Promise(resolve => setTimeout(resolve, 8000)); // Wait for exponential backoff

      // Verify the event eventually succeeded
      const finalStats = await eventQueueService.getQueueStats();
      expect(finalStats.completed).toBe(1);
      expect(finalStats.failed).toBe(0);
      expect(attemptCount).toBe(3);

      await eventWorker.stop();
      processorRegistry.unregister(failingProcessor);
    });

    it('should permanently fail events after max retry attempts', async () => {
      // Requirement 4.4: Maximum retry attempts
      
      let attemptCount = 0;
      const alwaysFailingProcessor = {
        process: async (event: QueuedEvent) => {
          attemptCount++;
          throw new Error(`Always fails - attempt ${attemptCount}`);
        },
        canHandle: (eventType: string) => eventType === 'always_failing_event',
        getName: () => 'AlwaysFailingProcessor'
      };

      processorRegistry.register(alwaysFailingProcessor);

      // Enqueue an always-failing event
      const eventId = await eventQueueService.enqueue('always_failing_event', { test: 'data' });

      // Create worker
      const workerConfig: Partial<EventWorkerConfig> = {
        pollingIntervalMs: 100,
        maxConcurrentEvents: 1,
        stopOnError: false
      };
      
      eventWorker = new EventWorker(eventQueueService, processorRegistry, workerConfig);
      await eventWorker.start();

      // Wait for all retry attempts
      await new Promise(resolve => setTimeout(resolve, 10000)); // Wait for all retries

      // Verify the event is permanently failed
      const finalStats = await eventQueueService.getQueueStats();
      expect(finalStats.failed).toBe(1);
      expect(finalStats.completed).toBe(0);

      // Verify max attempts were made (default is 3)
      expect(attemptCount).toBe(3);

      // Verify the event has error message
      const eventResult = await db.query(
        'SELECT status, attempts, error_message FROM event_queue WHERE id = $1',
        [eventId]
      );
      expect(eventResult.rows[0].status).toBe('failed');
      expect(eventResult.rows[0].attempts).toBe(3);
      expect(eventResult.rows[0].error_message).toContain('Always fails');

      await eventWorker.stop();
      processorRegistry.unregister(alwaysFailingProcessor);
    });

    it('should handle database errors during event processing', async () => {
      // Requirement 4.4: Handle processing failures
      
      // Create an event with invalid invoice ID to cause database error
      const invalidPayload: PaymentWebhookRequest = {
        event_id: `db-error-test-${Date.now()}`,
        type: 'payment_received',
        invoice_id: '00000000-0000-0000-0000-000000000000', // Non-existent invoice
        amount_cents: 5000
      };

      const eventId = await eventQueueService.enqueue('payment_webhook', invalidPayload);

      // Create worker
      const workerConfig: Partial<EventWorkerConfig> = {
        pollingIntervalMs: 100,
        maxConcurrentEvents: 1,
        stopOnError: false
      };
      
      eventWorker = new EventWorker(eventQueueService, processorRegistry, workerConfig);
      await eventWorker.start();

      // Wait for processing attempts
      await new Promise(resolve => setTimeout(resolve, 8000));

      // Verify the event failed due to database error
      const eventResult = await db.query(
        'SELECT status, attempts, error_message FROM event_queue WHERE id = $1',
        [eventId]
      );
      expect(eventResult.rows[0].status).toBe('failed');
      expect(eventResult.rows[0].attempts).toBe(3);
      expect(eventResult.rows[0].error_message).toContain('not found');

      await eventWorker.stop();
    });

    it('should calculate correct retry delays with exponential backoff', async () => {
      // Requirement 4.4: Exponential backoff implementation
      
      // Manually test the retry delay calculation by checking next_retry_at
      const eventId = await eventQueueService.enqueue('test_event', { test: 'data' });
      
      // Dequeue and mark as failed multiple times to test backoff
      const event = await eventQueueService.dequeue();
      expect(event).not.toBeNull();
      
      const startTime = Date.now();
      
      // First failure - should retry after 2^1 = 2 seconds
      await eventQueueService.markFailed(event!.id, 'First failure');
      
      let eventResult = await db.query(
        'SELECT next_retry_at, attempts FROM event_queue WHERE id = $1',
        [eventId]
      );
      
      expect(eventResult.rows[0].attempts).toBe(1);
      const firstRetryTime = new Date(eventResult.rows[0].next_retry_at).getTime();
      const firstDelay = firstRetryTime - startTime;
      expect(firstDelay).toBeGreaterThanOrEqual(1800); // ~2 seconds (allowing some variance)
      expect(firstDelay).toBeLessThanOrEqual(2200);

      // Wait and dequeue again for second failure
      await new Promise(resolve => setTimeout(resolve, 2100));
      const event2 = await eventQueueService.dequeue();
      expect(event2).not.toBeNull();
      
      // Second failure - should retry after 2^2 = 4 seconds
      const secondStartTime = Date.now();
      await eventQueueService.markFailed(event2!.id, 'Second failure');
      
      eventResult = await db.query(
        'SELECT next_retry_at, attempts FROM event_queue WHERE id = $1',
        [eventId]
      );
      
      expect(eventResult.rows[0].attempts).toBe(2);
      const secondRetryTime = new Date(eventResult.rows[0].next_retry_at).getTime();
      const secondDelay = secondRetryTime - secondStartTime;
      expect(secondDelay).toBeGreaterThanOrEqual(3800); // ~4 seconds
      expect(secondDelay).toBeLessThanOrEqual(4200);
    });
  });

  describe('Concurrent Processing Scenarios', () => {
    it('should handle high-volume event processing', async () => {
      // Requirement 4.1, 4.2: Handle high-volume traffic
      
      const numEvents = 20;
      const invoiceIds: string[] = [];

      // Create multiple invoices
      for (let i = 0; i < numEvents; i++) {
        const invoiceResult = await db.query(`
          INSERT INTO invoices (amount_cents, status)
          VALUES (10000, 'sent')
          RETURNING id
        `);
        invoiceIds.push(invoiceResult.rows[0].id);
      }

      // Enqueue many events quickly
      const enqueuePromises = invoiceIds.map((invoiceId, index) => {
        const payload: PaymentWebhookRequest = {
          event_id: `volume-test-${index}-${Date.now()}`,
          type: 'payment_received',
          invoice_id: invoiceId,
          amount_cents: 5000
        };
        return eventQueueService.enqueue('payment_webhook', payload);
      });

      await Promise.all(enqueuePromises);

      // Verify all events are queued
      const initialStats = await eventQueueService.getQueueStats();
      expect(initialStats.pending).toBe(numEvents);

      // Create worker with high concurrency
      const workerConfig: Partial<EventWorkerConfig> = {
        pollingIntervalMs: 50,
        maxConcurrentEvents: 5,
        stopOnError: false
      };
      
      eventWorker = new EventWorker(eventQueueService, processorRegistry, workerConfig);
      await eventWorker.start();

      // Wait for all events to be processed
      let allProcessed = false;
      let attempts = 0;
      const maxAttempts = 30;

      while (!allProcessed && attempts < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 500));
        const stats = await eventQueueService.getQueueStats();
        allProcessed = stats.pending === 0 && stats.completed === numEvents;
        attempts++;
      }

      expect(allProcessed).toBe(true);

      // Verify all payment events were created
      const paymentResult = await db.query(
        'SELECT COUNT(*) as count FROM payment_events WHERE event_id LIKE $1',
        ['volume-test-%']
      );
      expect(parseInt(paymentResult.rows[0].count)).toBe(numEvents);

      await eventWorker.stop();
    });

    it('should maintain worker statistics during processing', async () => {
      // Test worker statistics and monitoring
      
      const numEvents = 5;
      for (let i = 0; i < numEvents; i++) {
        const payload: PaymentWebhookRequest = {
          event_id: `stats-test-${i}-${Date.now()}`,
          type: 'payment_received',
          invoice_id: testInvoiceId,
          amount_cents: 1000
        };
        await eventQueueService.enqueue('payment_webhook', payload);
      }

      const workerConfig: Partial<EventWorkerConfig> = {
        pollingIntervalMs: 100,
        maxConcurrentEvents: 2,
        stopOnError: false
      };
      
      eventWorker = new EventWorker(eventQueueService, processorRegistry, workerConfig);
      
      // Check initial stats
      let stats = eventWorker.getStats();
      expect(stats.isRunning).toBe(false);
      expect(stats.processedEvents).toBe(0);
      expect(stats.failedEvents).toBe(0);
      expect(stats.currentlyProcessing).toBe(0);

      await eventWorker.start();

      // Check running stats
      stats = eventWorker.getStats();
      expect(stats.isRunning).toBe(true);
      expect(stats.startTime).toBeDefined();

      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 2000));

      // Check final stats
      stats = eventWorker.getStats();
      expect(stats.processedEvents).toBe(numEvents);
      expect(stats.failedEvents).toBe(0);
      expect(stats.lastProcessedAt).toBeDefined();

      await eventWorker.stop();

      // Check stopped stats
      stats = eventWorker.getStats();
      expect(stats.isRunning).toBe(false);
    });

    it('should gracefully stop worker and wait for current processing', async () => {
      // Test graceful shutdown
      
      // Create a slow processor to test graceful shutdown
      let processingStarted = false;
      let processingCompleted = false;
      
      const slowProcessor = {
        process: async (event: QueuedEvent) => {
          processingStarted = true;
          await new Promise(resolve => setTimeout(resolve, 1000)); // Slow processing
          processingCompleted = true;
        },
        canHandle: (eventType: string) => eventType === 'slow_event',
        getName: () => 'SlowProcessor'
      };

      processorRegistry.register(slowProcessor);

      // Enqueue slow event
      await eventQueueService.enqueue('slow_event', { test: 'data' });

      const workerConfig: Partial<EventWorkerConfig> = {
        pollingIntervalMs: 100,
        maxConcurrentEvents: 1,
        stopOnError: false
      };
      
      eventWorker = new EventWorker(eventQueueService, processorRegistry, workerConfig);
      await eventWorker.start();

      // Wait for processing to start
      while (!processingStarted) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }

      // Stop worker while processing
      const stopPromise = eventWorker.stop();
      
      // Verify processing completes before stop returns
      await stopPromise;
      expect(processingCompleted).toBe(true);

      processorRegistry.unregister(slowProcessor);
    });
  });
});
import { DefaultEventQueueService } from '../EventQueueService';
import { EventQueueRepository } from '../../repositories/EventQueueRepository';
import { QueuedEvent } from '../../types/models';
import { DatabaseError } from '../../types/errors';

// Mock the logger
jest.mock('../../utils/logger');

describe('EventQueueService', () => {
  let eventQueueService: DefaultEventQueueService;
  let mockEventQueueRepository: jest.Mocked<EventQueueRepository>;

  beforeEach(() => {
    // Create mock repository
    mockEventQueueRepository = {
      enqueue: jest.fn(),
      dequeue: jest.fn(),
      markCompleted: jest.fn(),
      markFailed: jest.fn(),
      getQueueStats: jest.fn(),
      cleanupCompletedEvents: jest.fn()
    } as any;

    eventQueueService = new DefaultEventQueueService(mockEventQueueRepository);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('enqueue', () => {
    it('should enqueue an event successfully', async () => {
      // Setup mocks
      const eventType = 'payment_webhook';
      const payload = { invoice_id: 'invoice-123', amount: 1000 };
      const expectedEventId = 'event-123';
      
      mockEventQueueRepository.enqueue.mockResolvedValue(expectedEventId);

      // Execute
      const result = await eventQueueService.enqueue(eventType, payload);

      // Verify
      expect(result).toBe(expectedEventId);
      expect(mockEventQueueRepository.enqueue).toHaveBeenCalledWith(eventType, payload);
    });

    it('should handle enqueue errors', async () => {
      // Setup mocks
      const eventType = 'payment_webhook';
      const payload = { invoice_id: 'invoice-123' };
      const error = new DatabaseError('Database connection failed', {});
      
      mockEventQueueRepository.enqueue.mockRejectedValue(error);

      // Execute and verify
      await expect(eventQueueService.enqueue(eventType, payload))
        .rejects.toThrow(DatabaseError);
    });
  });

  describe('dequeue', () => {
    it('should dequeue an event successfully', async () => {
      // Setup mocks
      const mockEvent: QueuedEvent = {
        id: 'event-123',
        event_type: 'payment_webhook',
        payload: { invoice_id: 'invoice-123' },
        status: 'processing',
        attempts: 0,
        max_attempts: 3,
        created_at: new Date(),
        updated_at: new Date()
      };
      
      mockEventQueueRepository.dequeue.mockResolvedValue(mockEvent);

      // Execute
      const result = await eventQueueService.dequeue();

      // Verify
      expect(result).toEqual(mockEvent);
      expect(mockEventQueueRepository.dequeue).toHaveBeenCalled();
    });

    it('should return null when no events available', async () => {
      // Setup mocks
      mockEventQueueRepository.dequeue.mockResolvedValue(null);

      // Execute
      const result = await eventQueueService.dequeue();

      // Verify
      expect(result).toBeNull();
      expect(mockEventQueueRepository.dequeue).toHaveBeenCalled();
    });

    it('should handle dequeue errors', async () => {
      // Setup mocks
      const error = new DatabaseError('Database connection failed', {});
      mockEventQueueRepository.dequeue.mockRejectedValue(error);

      // Execute and verify
      await expect(eventQueueService.dequeue())
        .rejects.toThrow(DatabaseError);
    });
  });

  describe('markCompleted', () => {
    it('should mark event as completed successfully', async () => {
      // Setup mocks
      const eventId = 'event-123';
      mockEventQueueRepository.markCompleted.mockResolvedValue();

      // Execute
      await eventQueueService.markCompleted(eventId);

      // Verify
      expect(mockEventQueueRepository.markCompleted).toHaveBeenCalledWith(eventId);
    });

    it('should handle mark completed errors', async () => {
      // Setup mocks
      const eventId = 'event-123';
      const error = new DatabaseError('Event not found', { eventId });
      mockEventQueueRepository.markCompleted.mockRejectedValue(error);

      // Execute and verify
      await expect(eventQueueService.markCompleted(eventId))
        .rejects.toThrow(DatabaseError);
    });
  });

  describe('markFailed', () => {
    it('should mark event as failed successfully', async () => {
      // Setup mocks
      const eventId = 'event-123';
      const errorMessage = 'Processing failed';
      mockEventQueueRepository.markFailed.mockResolvedValue();

      // Execute
      await eventQueueService.markFailed(eventId, errorMessage);

      // Verify
      expect(mockEventQueueRepository.markFailed).toHaveBeenCalledWith(eventId, errorMessage);
    });

    it('should handle mark failed errors', async () => {
      // Setup mocks
      const eventId = 'event-123';
      const errorMessage = 'Processing failed';
      const error = new DatabaseError('Event not found', { eventId });
      mockEventQueueRepository.markFailed.mockRejectedValue(error);

      // Execute and verify
      await expect(eventQueueService.markFailed(eventId, errorMessage))
        .rejects.toThrow(DatabaseError);
    });
  });

  describe('processWithRetry', () => {
    it('should process successfully on first attempt', async () => {
      // Setup mocks
      const eventId = 'event-123';
      const expectedResult = 'success';
      const processor = jest.fn().mockResolvedValue(expectedResult);
      mockEventQueueRepository.markCompleted.mockResolvedValue();

      // Execute
      const result = await eventQueueService.processWithRetry(eventId, processor);

      // Verify
      expect(result).toBe(expectedResult);
      expect(processor).toHaveBeenCalledTimes(1);
      expect(mockEventQueueRepository.markCompleted).toHaveBeenCalledWith(eventId);
      expect(mockEventQueueRepository.markFailed).not.toHaveBeenCalled();
    });

    it('should retry on failure and succeed on second attempt', async () => {
      // Setup mocks
      const eventId = 'event-123';
      const expectedResult = 'success';
      const processor = jest.fn()
        .mockRejectedValueOnce(new Error('First attempt failed'))
        .mockResolvedValueOnce(expectedResult);
      
      mockEventQueueRepository.markFailed.mockResolvedValue();
      mockEventQueueRepository.markCompleted.mockResolvedValue();

      // Mock setTimeout to avoid actual delays in tests
      jest.spyOn(global, 'setTimeout').mockImplementation((callback: any) => {
        callback();
        return {} as any;
      });

      // Execute
      const result = await eventQueueService.processWithRetry(eventId, processor, 3);

      // Verify
      expect(result).toBe(expectedResult);
      expect(processor).toHaveBeenCalledTimes(2);
      expect(mockEventQueueRepository.markFailed).toHaveBeenCalledTimes(1);
      expect(mockEventQueueRepository.markCompleted).toHaveBeenCalledWith(eventId);

      // Cleanup
      jest.restoreAllMocks();
    });

    it('should fail permanently after max retries', async () => {
      // Setup mocks
      const eventId = 'event-123';
      const maxRetries = 2;
      const processor = jest.fn().mockRejectedValue(new Error('Always fails'));
      
      mockEventQueueRepository.markFailed.mockResolvedValue();

      // Mock setTimeout to avoid actual delays in tests
      jest.spyOn(global, 'setTimeout').mockImplementation((callback: any) => {
        callback();
        return {} as any;
      });

      // Execute and verify
      await expect(eventQueueService.processWithRetry(eventId, processor, maxRetries))
        .rejects.toThrow(DatabaseError);

      expect(processor).toHaveBeenCalledTimes(maxRetries);
      expect(mockEventQueueRepository.markFailed).toHaveBeenCalledTimes(maxRetries);
      expect(mockEventQueueRepository.markCompleted).not.toHaveBeenCalled();

      // Cleanup
      jest.restoreAllMocks();
    });

    it('should use default max retries when not specified', async () => {
      // Setup mocks
      const eventId = 'event-123';
      const processor = jest.fn().mockRejectedValue(new Error('Always fails'));
      
      mockEventQueueRepository.markFailed.mockResolvedValue();

      // Mock setTimeout to avoid actual delays in tests
      jest.spyOn(global, 'setTimeout').mockImplementation((callback: any) => {
        callback();
        return {} as any;
      });

      // Execute and verify
      await expect(eventQueueService.processWithRetry(eventId, processor))
        .rejects.toThrow(DatabaseError);

      expect(processor).toHaveBeenCalledTimes(3); // Default max retries
      expect(mockEventQueueRepository.markFailed).toHaveBeenCalledTimes(3);

      // Cleanup
      jest.restoreAllMocks();
    });
  });

  describe('getQueueStats', () => {
    it('should return queue statistics when repository supports it', async () => {
      // Setup mocks
      const expectedStats = {
        pending: 5,
        processing: 2,
        failed: 1,
        completed: 10
      };
      
      (mockEventQueueRepository as any).getQueueStats.mockResolvedValue(expectedStats);

      // Execute
      const result = await eventQueueService.getQueueStats();

      // Verify
      expect(result).toEqual(expectedStats);
      expect(mockEventQueueRepository.getQueueStats).toHaveBeenCalled();
    });

    it('should throw error when repository does not support stats', async () => {
      // Setup mocks - remove getQueueStats method
      delete (mockEventQueueRepository as any).getQueueStats;

      // Execute and verify
      await expect(eventQueueService.getQueueStats())
        .rejects.toThrow(DatabaseError);
    });
  });

  describe('cleanupCompletedEvents', () => {
    it('should cleanup completed events when repository supports it', async () => {
      // Setup mocks
      const olderThanDays = 7;
      const expectedDeletedCount = 15;
      
      (mockEventQueueRepository as any).cleanupCompletedEvents.mockResolvedValue(expectedDeletedCount);

      // Execute
      const result = await eventQueueService.cleanupCompletedEvents(olderThanDays);

      // Verify
      expect(result).toBe(expectedDeletedCount);
      expect(mockEventQueueRepository.cleanupCompletedEvents).toHaveBeenCalledWith(olderThanDays);
    });

    it('should use default days when not specified', async () => {
      // Setup mocks
      const expectedDeletedCount = 10;
      
      (mockEventQueueRepository as any).cleanupCompletedEvents.mockResolvedValue(expectedDeletedCount);

      // Execute
      const result = await eventQueueService.cleanupCompletedEvents();

      // Verify
      expect(result).toBe(expectedDeletedCount);
      expect(mockEventQueueRepository.cleanupCompletedEvents).toHaveBeenCalledWith(7);
    });

    it('should throw error when repository does not support cleanup', async () => {
      // Setup mocks - remove cleanupCompletedEvents method
      delete (mockEventQueueRepository as any).cleanupCompletedEvents;

      // Execute and verify
      await expect(eventQueueService.cleanupCompletedEvents())
        .rejects.toThrow(DatabaseError);
    });
  });
});
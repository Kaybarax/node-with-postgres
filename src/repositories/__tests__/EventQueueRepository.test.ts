import { PostgresEventQueueRepository } from '../EventQueueRepository';
import { db } from '../../database/connection';
import { DatabaseError } from '../../types/errors';
import { QueuedEvent } from '../../types/models';

// Mock the database connection
jest.mock('../../database/connection');
jest.mock('../../utils/logger');

const mockDb = db as jest.Mocked<typeof db>;

describe('PostgresEventQueueRepository', () => {
  let repository: PostgresEventQueueRepository;

  beforeEach(() => {
    repository = new PostgresEventQueueRepository();
    jest.clearAllMocks();
  });

  describe('enqueue', () => {
    it('should enqueue an event successfully', async () => {
      const eventType = 'payment_event';
      const payload = { invoice_id: '123', amount: 5000 };
      const mockEventId = '456e7890-e89b-12d3-a456-426614174001';

      mockDb.query.mockResolvedValue({
        rows: [{ id: mockEventId }],
        rowCount: 1,
      });

      const result = await repository.enqueue(eventType, payload);

      expect(result).toBe(mockEventId);
      expect(mockDb.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO event_queue'), [
        eventType,
        JSON.stringify(payload),
      ]);
    });

    it('should throw DatabaseError when enqueue fails', async () => {
      const error = new Error('Connection failed');
      mockDb.query.mockRejectedValue(error);

      await expect(repository.enqueue('test_event', {})).rejects.toThrow(DatabaseError);
      await expect(repository.enqueue('test_event', {})).rejects.toThrow('Failed to enqueue event');
    });
  });

  describe('dequeue', () => {
    it('should dequeue an event successfully', async () => {
      const mockEventRow = {
        id: '456e7890-e89b-12d3-a456-426614174001',
        event_type: 'payment_event',
        payload: '{"invoice_id":"123","amount":5000}',
        status: 'pending',
        attempts: 0,
        max_attempts: 3,
        next_retry_at: null,
        error_message: null,
        created_at: '2023-01-01T00:00:00Z',
        updated_at: '2023-01-01T00:00:00Z',
      };

      // Mock the transaction callback
      mockDb.transaction.mockImplementation(async callback => {
        const mockClient = {
          query: jest
            .fn()
            .mockResolvedValueOnce({ rows: [mockEventRow], rowCount: 1 }) // SELECT
            .mockResolvedValueOnce({ rowCount: 1 }), // UPDATE
        };
        return await callback(mockClient as any);
      });

      const result = await repository.dequeue();

      expect(result).toEqual({
        id: mockEventRow.id,
        event_type: mockEventRow.event_type,
        payload: { invoice_id: '123', amount: 5000 },
        status: 'processing',
        attempts: 0,
        max_attempts: 3,
        created_at: new Date('2023-01-01T00:00:00Z'),
        updated_at: expect.any(Date),
      });
    });

    it('should return null when no events are available', async () => {
      mockDb.transaction.mockImplementation(async callback => {
        const mockClient = {
          query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
        };
        return await callback(mockClient as any);
      });

      const result = await repository.dequeue();

      expect(result).toBeNull();
    });

    it('should throw DatabaseError when dequeue fails', async () => {
      const error = new Error('Transaction failed');
      mockDb.transaction.mockRejectedValue(error);

      await expect(repository.dequeue()).rejects.toThrow(DatabaseError);
      await expect(repository.dequeue()).rejects.toThrow('Failed to dequeue event');
    });
  });

  describe('markCompleted', () => {
    it('should mark an event as completed successfully', async () => {
      mockDb.query.mockResolvedValue({
        rowCount: 1,
      });

      await repository.markCompleted('test-event-id');

      expect(mockDb.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE event_queue'), ['test-event-id']);
    });

    it('should throw DatabaseError when event not found or not processing', async () => {
      mockDb.query.mockResolvedValue({
        rowCount: 0,
      });

      await expect(repository.markCompleted('non-existent-id')).rejects.toThrow(DatabaseError);
      await expect(repository.markCompleted('non-existent-id')).rejects.toThrow(
        'Event not found or not in processing state',
      );
    });

    it('should throw DatabaseError when update fails', async () => {
      const error = new Error('Connection failed');
      mockDb.query.mockRejectedValue(error);

      await expect(repository.markCompleted('test-id')).rejects.toThrow(DatabaseError);
    });
  });

  describe('markFailed', () => {
    it('should mark event for retry when under max attempts', async () => {
      const mockEventRow = {
        attempts: 1,
        max_attempts: 3,
      };

      mockDb.transaction.mockImplementation(async callback => {
        const mockClient = {
          query: jest
            .fn()
            .mockResolvedValueOnce({ rows: [mockEventRow], rowCount: 1 }) // SELECT
            .mockResolvedValueOnce({ rowCount: 1 }), // UPDATE
        };
        return await callback(mockClient as any);
      });

      await repository.markFailed('test-event-id', 'Processing error');

      expect(mockDb.transaction).toHaveBeenCalled();
    });

    it('should permanently fail event when max attempts reached', async () => {
      const mockEventRow = {
        attempts: 2,
        max_attempts: 3,
      };

      mockDb.transaction.mockImplementation(async callback => {
        const mockClient = {
          query: jest
            .fn()
            .mockResolvedValueOnce({ rows: [mockEventRow], rowCount: 1 }) // SELECT
            .mockResolvedValueOnce({ rowCount: 1 }), // UPDATE
        };
        return await callback(mockClient as any);
      });

      await repository.markFailed('test-event-id', 'Final processing error');

      expect(mockDb.transaction).toHaveBeenCalled();
    });

    it('should throw DatabaseError when event not found', async () => {
      mockDb.transaction.mockImplementation(async callback => {
        const mockClient = {
          query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
        };
        return await callback(mockClient as any);
      });

      await expect(repository.markFailed('non-existent-id', 'error')).rejects.toThrow(DatabaseError);
    });

    it('should throw DatabaseError when transaction fails', async () => {
      const error = new Error('Transaction failed');
      mockDb.transaction.mockRejectedValue(error);

      await expect(repository.markFailed('test-id', 'error')).rejects.toThrow(DatabaseError);
    });
  });

  describe('getQueueStats', () => {
    it('should return queue statistics', async () => {
      const mockStatsRows = [
        { status: 'pending', count: '5' },
        { status: 'processing', count: '2' },
        { status: 'completed', count: '10' },
        { status: 'failed', count: '1' },
      ];

      mockDb.query.mockResolvedValue({
        rows: mockStatsRows,
        rowCount: 4,
      });

      const result = await repository.getQueueStats();

      expect(result).toEqual({
        pending: 5,
        processing: 2,
        completed: 10,
        failed: 1,
      });
    });

    it('should return zero stats when no events exist', async () => {
      mockDb.query.mockResolvedValue({
        rows: [],
        rowCount: 0,
      });

      const result = await repository.getQueueStats();

      expect(result).toEqual({
        pending: 0,
        processing: 0,
        completed: 0,
        failed: 0,
      });
    });

    it('should throw DatabaseError when query fails', async () => {
      const error = new Error('Connection failed');
      mockDb.query.mockRejectedValue(error);

      await expect(repository.getQueueStats()).rejects.toThrow(DatabaseError);
    });
  });

  describe('cleanupCompletedEvents', () => {
    it('should cleanup completed events successfully', async () => {
      mockDb.query.mockResolvedValue({
        rowCount: 5,
      });

      const result = await repository.cleanupCompletedEvents(7);

      expect(result).toBe(5);
      expect(mockDb.query).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM event_queue'));
    });

    it('should use default cleanup period when not specified', async () => {
      mockDb.query.mockResolvedValue({
        rowCount: 3,
      });

      const result = await repository.cleanupCompletedEvents();

      expect(result).toBe(3);
    });

    it('should throw DatabaseError when cleanup fails', async () => {
      const error = new Error('Connection failed');
      mockDb.query.mockRejectedValue(error);

      await expect(repository.cleanupCompletedEvents()).rejects.toThrow(DatabaseError);
    });
  });
});

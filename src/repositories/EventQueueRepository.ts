import { PoolClient } from 'pg';
import { db } from '../database/connection';
import { QueuedEvent, QueuedEventStatus } from '../types/models';
import { DatabaseError } from '../types/errors';
import { logger } from '../utils/logger';

export interface EventQueueRepository {
  enqueue(eventType: string, payload: object): Promise<string>;
  dequeue(): Promise<QueuedEvent | null>;
  markCompleted(eventId: string): Promise<void>;
  markFailed(eventId: string, errorMessage: string): Promise<void>;
  getQueueStats(): Promise<{
    pending: number;
    processing: number;
    failed: number;
    completed: number;
  }>;
  cleanupCompletedEvents(olderThanDays?: number): Promise<number>;
}

export class PostgresEventQueueRepository implements EventQueueRepository {
  /**
   * Add an event to the queue
   */
  async enqueue(eventType: string, payload: object): Promise<string> {
    try {
      const query = `
        INSERT INTO event_queue (event_type, payload)
        VALUES ($1, $2)
        RETURNING id
      `;
      
      const result = await db.query(query, [eventType, JSON.stringify(payload)]);
      const eventId = result.rows[0].id;

      logger.info('Event enqueued', {
        eventId,
        eventType,
        payloadSize: JSON.stringify(payload).length
      });

      return eventId;
    } catch (error) {
      logger.error('Failed to enqueue event', {
        eventType,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to enqueue event: ${(error as Error).message}`, {
        eventType
      });
    }
  }

  /**
   * Dequeue the next available event for processing
   * Uses database-level locking to prevent concurrent processing of the same event
   */
  async dequeue(): Promise<QueuedEvent | null> {
    try {
      // Use a transaction to atomically select and lock an event
      const result = await db.transaction(async (client) => {
        // Select the next available event with row-level locking
        const selectQuery = `
          SELECT id, event_type, payload, status, attempts, max_attempts, 
                 next_retry_at, error_message, created_at, updated_at
          FROM event_queue
          WHERE status = 'pending' 
             OR (status = 'failed' AND attempts < max_attempts AND next_retry_at <= NOW())
          ORDER BY created_at ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        `;
        
        const selectResult = await client.query(selectQuery);
        
        if (selectResult.rows.length === 0) {
          return null;
        }

        const row = selectResult.rows[0];
        
        // Mark the event as processing
        const updateQuery = `
          UPDATE event_queue
          SET status = 'processing', updated_at = NOW()
          WHERE id = $1
        `;
        
        await client.query(updateQuery, [row.id]);

        // Row payload may already be an object if pg parsed json/jsonb; support both string and object
        let parsedPayload: any;
        try {
          if (row.payload === null || row.payload === undefined) {
            parsedPayload = {};
          } else if (typeof row.payload === 'string') {
            parsedPayload = JSON.parse(row.payload);
          } else {
            // Assume already parsed JSON object
            parsedPayload = row.payload;
          }
        } catch (e) {
          logger.error('Failed to parse event payload', { eventId: row.id, rawPayloadType: typeof row.payload, error: (e as Error).message });
          throw e;
        }

        const queuedEvent: QueuedEvent = {
          id: row.id,
          event_type: row.event_type,
          payload: parsedPayload,
          status: 'processing',
          attempts: row.attempts,
          max_attempts: row.max_attempts,
          ...(row.next_retry_at && { next_retry_at: new Date(row.next_retry_at) }),
          ...(row.error_message && { error_message: row.error_message }),
          created_at: new Date(row.created_at),
          updated_at: new Date()
        };

        return queuedEvent;
      });

      if (result) {
        logger.info('Event dequeued for processing', {
          eventId: result.id,
          eventType: result.event_type,
          attempts: result.attempts
        });
      } else {
        logger.debug('No events available for processing');
      }

      return result;
    } catch (error) {
      logger.error('Failed to dequeue event', {
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to dequeue event: ${(error as Error).message}`);
    }
  }

  /**
   * Mark an event as completed and remove it from the queue
   */
  async markCompleted(eventId: string): Promise<void> {
    try {
      const query = `
        UPDATE event_queue
        SET status = 'completed', updated_at = NOW()
        WHERE id = $1 AND status = 'processing'
      `;
      
      const result = await db.query(query, [eventId]);
      
      if (result.rowCount === 0) {
        logger.warn('Attempted to mark non-processing event as completed', { eventId });
        throw new DatabaseError(`Event not found or not in processing state: ${eventId}`, {
          eventId
        });
      }

      logger.info('Event marked as completed', { eventId });
    } catch (error) {
      if (error instanceof DatabaseError) {
        throw error;
      }
      
      logger.error('Failed to mark event as completed', {
        eventId,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to mark event as completed: ${(error as Error).message}`, {
        eventId
      });
    }
  }

  /**
   * Mark an event as failed and implement retry logic with exponential backoff
   */
  async markFailed(eventId: string, errorMessage: string): Promise<void> {
    try {
      const result = await db.transaction(async (client) => {
        // Get current event state
        const selectQuery = `
          SELECT attempts, max_attempts
          FROM event_queue
          WHERE id = $1 AND status = 'processing'
        `;
        
        const selectResult = await client.query(selectQuery, [eventId]);
        
        if (selectResult.rows.length === 0) {
          throw new DatabaseError(`Event not found or not in processing state: ${eventId}`, {
            eventId
          });
        }

        const { attempts, max_attempts } = selectResult.rows[0];
        const newAttempts = attempts + 1;
        
        let updateQuery: string;
        let updateParams: any[];

        if (newAttempts >= max_attempts) {
          // Permanently failed - no more retries
          updateQuery = `
            UPDATE event_queue
            SET status = 'failed', 
                attempts = $1, 
                error_message = $2, 
                updated_at = NOW()
            WHERE id = $3
          `;
          updateParams = [newAttempts, errorMessage, eventId];
          
          logger.warn('Event permanently failed after max attempts', {
            eventId,
            attempts: newAttempts,
            maxAttempts: max_attempts
          });
        } else {
          // Schedule for retry with exponential backoff: 2^attempts seconds
          const retryDelaySeconds = Math.pow(2, newAttempts);
          updateQuery = `
            UPDATE event_queue
            SET status = 'failed', 
                attempts = $1, 
                error_message = $2, 
                next_retry_at = NOW() + INTERVAL '${retryDelaySeconds} seconds',
                updated_at = NOW()
            WHERE id = $3
          `;
          updateParams = [newAttempts, errorMessage, eventId];
          
          logger.info('Event marked for retry', {
            eventId,
            attempts: newAttempts,
            retryDelaySeconds,
            nextRetryAt: new Date(Date.now() + retryDelaySeconds * 1000)
          });
        }

        await client.query(updateQuery, updateParams);
        return { attempts: newAttempts, maxAttempts: max_attempts };
      });

      logger.info('Event marked as failed', {
        eventId,
        attempts: result.attempts,
        willRetry: result.attempts < result.maxAttempts
      });
    } catch (error) {
      if (error instanceof DatabaseError) {
        throw error;
      }
      
      logger.error('Failed to mark event as failed', {
        eventId,
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to mark event as failed: ${(error as Error).message}`, {
        eventId
      });
    }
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
      const query = `
        SELECT 
          status,
          COUNT(*) as count
        FROM event_queue
        GROUP BY status
      `;
      
      const result = await db.query(query);
      
      const stats = {
        pending: 0,
        processing: 0,
        failed: 0,
        completed: 0
      };

      result.rows.forEach((row: any) => {
        stats[row.status as keyof typeof stats] = parseInt(row.count, 10);
      });

      return stats;
    } catch (error) {
      logger.error('Failed to get queue statistics', {
        error: (error as Error).message
      });
      throw new DatabaseError(`Failed to get queue statistics: ${(error as Error).message}`);
    }
  }

  /**
   * Clean up completed events older than specified days
   */
  async cleanupCompletedEvents(olderThanDays: number = 7): Promise<number> {
    try {
      const query = `
        DELETE FROM event_queue
        WHERE status = 'completed' 
          AND updated_at < NOW() - INTERVAL '${olderThanDays} days'
      `;
      
      const result = await db.query(query);
      const deletedCount = result.rowCount || 0;

      logger.info('Completed events cleaned up', {
        deletedCount,
        olderThanDays
      });

      return deletedCount;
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
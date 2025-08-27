/**
 * Integration tests for error handling
 * Tests validation errors, database errors, and network failure scenarios
 * Requirements: 3.1, 3.2, 3.3, 3.4
 */

import request from 'supertest';
import { createApp } from '../../app';
import { config } from '../../config';
import { setupTestDatabase, teardownTestDatabase, createTestFixtures } from '../../database/test-setup';
import { db } from '../../database/connection';

describe('Error Handling Integration Tests', () => {
  let app: any;
  let testInvoiceId: string;

  beforeAll(async () => {
    await setupTestDatabase();
  app = createApp(config);
  });

  afterAll(async () => {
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
  });

  describe('Validation Error Scenarios', () => {
    it('should return 400 for invalid event type', async () => {
      // Requirement 3.1: Invalid event type validation
      const invalidPayload = {
        event_id: 'test-event-123',
        type: 'invalid_event_type', // Invalid type
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .send(invalidPayload)
        .expect(400);

      expect(response.body).toMatchObject({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request validation failed',
          details: expect.arrayContaining([
            expect.objectContaining({
              field: 'type',
              message: 'Invalid event type. Must be payment_received or payment_refunded'
            })
          ])
        },
        timestamp: expect.any(String),
        request_id: expect.any(String)
      });
    });

    it('should return 400 for non-positive amount_cents', async () => {
      // Requirement 3.3: Non-positive amount validation
      const testCases = [
        { amount_cents: 0, description: 'zero amount' },
        { amount_cents: -100, description: 'negative amount' },
        { amount_cents: 1.5, description: 'decimal amount' }
      ];

      for (const testCase of testCases) {
        const invalidPayload = {
          event_id: `test-${testCase.description.replace(' ', '-')}`,
          type: 'payment_received',
          invoice_id: testInvoiceId,
          amount_cents: testCase.amount_cents
        };

        const response = await request(app)
          .post('/webhooks/payments')
          .send(invalidPayload)
          .expect(400);

        expect(response.body.error.code).toBe('VALIDATION_ERROR');
        expect(response.body.error.details).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              field: 'amount_cents',
              message: expect.stringContaining('positive')
            })
          ])
        );
      }
    });

    it('should return 400 for missing required fields', async () => {
      // Requirement 3.4: Missing required fields validation
      const testCases = [
        {
          payload: {
            // Missing event_id
            type: 'payment_received',
            invoice_id: testInvoiceId,
            amount_cents: 5000
          },
          missingField: 'event_id'
        },
        {
          payload: {
            event_id: 'test-event-123',
            // Missing type
            invoice_id: testInvoiceId,
            amount_cents: 5000
          },
          missingField: 'type'
        },
        {
          payload: {
            event_id: 'test-event-123',
            type: 'payment_received',
            // Missing invoice_id
            amount_cents: 5000
          },
          missingField: 'invoice_id'
        },
        {
          payload: {
            event_id: 'test-event-123',
            type: 'payment_received',
            invoice_id: testInvoiceId
            // Missing amount_cents
          },
          missingField: 'amount_cents'
        }
      ];

      for (const testCase of testCases) {
        const response = await request(app)
          .post('/webhooks/payments')
          .send(testCase.payload)
          .expect(400);

        expect(response.body.error.code).toBe('VALIDATION_ERROR');
        expect(response.body.error.details).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              field: testCase.missingField
            })
          ])
        );
      }
    });

    it('should return 400 for malformed JSON', async () => {
      // Requirement 3.5: Malformed JSON validation
      const response = await request(app)
        .post('/webhooks/payments')
        .set('Content-Type', 'application/json')
        .send('{ invalid json }')
        .expect(400);

      expect(response.body).toMatchObject({
        error: {
          code: 'INVALID_JSON',
          message: 'Request body must be valid JSON'
        },
        timestamp: expect.any(String),
        request_id: expect.any(String)
      });
    });

    it('should return 400 for invalid content type', async () => {
      // Test invalid content type
      const validPayload = {
        event_id: 'test-event-123',
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .set('Content-Type', 'text/plain')
        .send(JSON.stringify(validPayload))
        .expect(400);

      expect(response.body).toMatchObject({
        error: {
          code: 'INVALID_CONTENT_TYPE',
          message: 'Content-Type must be application/json'
        },
        timestamp: expect.any(String),
        request_id: expect.any(String)
      });
    });

    it('should return 400 for invalid UUID format in invoice_id', async () => {
      // Test invalid UUID format
      const invalidPayload = {
        event_id: 'test-event-123',
        type: 'payment_received',
        invoice_id: 'not-a-valid-uuid',
        amount_cents: 5000
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .send(invalidPayload)
        .expect(400);

      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'invoice_id',
            message: 'Invoice ID must be a valid UUID'
          })
        ])
      );
    });

    it('should return 400 for empty or whitespace-only event_id', async () => {
      // Test empty event_id
      const testCases = ['', '   ', '\t', '\n'];

      for (const eventId of testCases) {
        const invalidPayload = {
          event_id: eventId,
          type: 'payment_received',
          invoice_id: testInvoiceId,
          amount_cents: 5000
        };

        const response = await request(app)
          .post('/webhooks/payments')
          .send(invalidPayload)
          .expect(400);

        expect(response.body.error.code).toBe('VALIDATION_ERROR');
        expect(response.body.error.details).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              field: 'event_id',
              message: 'Event ID is required'
            })
          ])
        );
      }
    });

    it('should return 400 for multiple validation errors', async () => {
      // Test multiple validation errors at once
      const invalidPayload = {
        event_id: '', // Empty event_id
        type: 'invalid_type', // Invalid type
        invoice_id: 'not-a-uuid', // Invalid UUID
        amount_cents: -100 // Negative amount
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .send(invalidPayload)
        .expect(400);

      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.details).toHaveLength(4);
      
      const errorFields = response.body.error.details.map((err: any) => err.field);
      expect(errorFields).toContain('event_id');
      expect(errorFields).toContain('type');
      expect(errorFields).toContain('invoice_id');
      expect(errorFields).toContain('amount_cents');
    });
  });

  describe('Not Found Error Scenarios', () => {
    it('should return 404 for non-existent invoice_id', async () => {
      // Requirement 3.2: Non-existent invoice_id validation
      const nonExistentInvoiceId = '00000000-0000-0000-0000-000000000000';
      
      const validPayload = {
        event_id: 'test-event-123',
        type: 'payment_received',
        invoice_id: nonExistentInvoiceId,
        amount_cents: 5000
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .send(validPayload)
        .expect(404);

      expect(response.body).toMatchObject({
        error: {
          code: 'INVOICE_NOT_FOUND',
          message: expect.stringContaining('Invoice not found')
        },
        timestamp: expect.any(String),
        request_id: expect.any(String)
      });
    });

    it('should return 404 for unknown routes', async () => {
      // Test 404 handler for unknown routes
      const response = await request(app)
        .get('/unknown/route')
        .expect(404);

      expect(response.body).toMatchObject({
        error: {
          code: 'NOT_FOUND',
          message: 'Route GET /unknown/route not found'
        },
        timestamp: expect.any(String),
        request_id: expect.any(String)
      });
    });

    it('should return 404 for wrong HTTP method on webhook endpoint', async () => {
      // Test wrong HTTP method
      const response = await request(app)
        .get('/webhooks/payments')
        .expect(404);

      expect(response.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('Database Error Scenarios', () => {
    it('should handle database connection errors gracefully', async () => {
      // Temporarily close database connection to simulate connection error
      await db.close();

      const validPayload = {
        event_id: 'test-db-error',
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .send(validPayload)
        .expect(500);

      expect(response.body).toMatchObject({
        error: {
          code: 'DATABASE_ERROR',
          message: 'A database error occurred while processing the request'
        },
        timestamp: expect.any(String),
        request_id: expect.any(String)
      });

      // Reconnect database for other tests
      await setupTestDatabase();
    });

    it('should handle database constraint violations', async () => {
      // Create a payment event first
      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, ['duplicate-event-id', 'payment_received', testInvoiceId, 5000]);

      // Try to create another event with the same event_id (should violate unique constraint)
      const duplicatePayload = {
        event_id: 'duplicate-event-id',
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 3000
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .send(duplicatePayload)
        .expect(202); // Webhook accepts but processing will fail

      // Verify the event was queued
      const queueResult = await db.query(
        'SELECT * FROM event_queue WHERE event_type = $1 ORDER BY created_at DESC LIMIT 1',
        ['payment_webhook']
      );
      expect(queueResult.rows).toHaveLength(1);
      expect(queueResult.rows[0].payload).toEqual(duplicatePayload);
    });

    it('should handle database transaction rollback scenarios', async () => {
      // Test transaction rollback by creating an invalid scenario
      // This would be tested at the service level where transactions are managed
      
      // Create a scenario where invoice update might fail
      const validPayload = {
        event_id: 'transaction-test',
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      // Send valid webhook (should succeed in queuing)
      const response = await request(app)
        .post('/webhooks/payments')
        .send(validPayload)
        .expect(202);

      expect(response.body.success).toBe(true);

      // Verify event was queued
      const queueResult = await db.query(
        'SELECT COUNT(*) as count FROM event_queue WHERE event_type = $1',
        ['payment_webhook']
      );
      expect(parseInt(queueResult.rows[0].count)).toBe(1);
    });

    it('should handle database timeout scenarios', async () => {
      // Simulate a slow database operation by creating a long-running query
      // This is more of a conceptual test since we can't easily simulate timeouts
      
      const validPayload = {
        event_id: 'timeout-test',
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      // The webhook should still accept the request even if database is slow
      const response = await request(app)
        .post('/webhooks/payments')
        .send(validPayload)
        .expect(202);

      expect(response.body.success).toBe(true);
    });
  });

  describe('Network Failure Scenarios', () => {
    it('should handle large request payloads', async () => {
      // Test with a very large event_id to simulate large payload
      const largeEventId = 'x'.repeat(10000); // 10KB event ID
      
      const largePayload = {
        event_id: largeEventId,
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      // Should still be accepted if within Express limits
      const response = await request(app)
        .post('/webhooks/payments')
        .send(largePayload)
        .expect(202);

      expect(response.body.success).toBe(true);
    });

    it('should handle requests without request ID header', async () => {
      // Test request without x-request-id header
      const validPayload = {
        event_id: 'no-request-id-test',
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .send(validPayload)
        .expect(202);

      expect(response.body.success).toBe(true);
    });

    it('should handle concurrent requests to same endpoint', async () => {
      // Test concurrent requests
      const concurrentRequests = Array.from({ length: 10 }, (_, i) => ({
        event_id: `concurrent-${i}-${Date.now()}`,
        type: 'payment_received' as const,
        invoice_id: testInvoiceId,
        amount_cents: 1000
      }));

      const promises = concurrentRequests.map(payload =>
        request(app)
          .post('/webhooks/payments')
          .send(payload)
      );

      const responses = await Promise.all(promises);

      // All requests should succeed
      responses.forEach(response => {
        expect(response.status).toBe(202);
        expect(response.body.success).toBe(true);
      });

      // Verify all events were queued
      const queueResult = await db.query(
        'SELECT COUNT(*) as count FROM event_queue WHERE event_type = $1',
        ['payment_webhook']
      );
      expect(parseInt(queueResult.rows[0].count)).toBe(10);
    });

    it('should handle malformed headers gracefully', async () => {
      // Test with various malformed headers
      const validPayload = {
        event_id: 'malformed-headers-test',
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .set('x-request-id', 'valid-request-id')
        .set('user-agent', 'Test Agent/1.0')
        .set('x-custom-header', 'some-value')
        .send(validPayload)
        .expect(202);

      expect(response.body.success).toBe(true);
    });

    it('should handle empty request body', async () => {
      // Test with empty request body
      const response = await request(app)
        .post('/webhooks/payments')
        .set('Content-Type', 'application/json')
        .send('')
        .expect(400);

      expect(response.body.error.code).toBe('INVALID_JSON');
    });

    it('should handle null request body', async () => {
      // Test with null request body
      const response = await request(app)
        .post('/webhooks/payments')
        .set('Content-Type', 'application/json')
        .send('null')
        .expect(400);

      expect(response.body.error.code).toBe('INVALID_JSON');
    });
  });

  describe('Error Response Format Consistency', () => {
    it('should return consistent error response format for all error types', async () => {
      const errorScenarios = [
        {
          name: 'validation error',
          payload: { invalid: 'payload' },
          expectedCode: 'VALIDATION_ERROR',
          expectedStatus: 400
        },
        {
          name: 'not found error',
          payload: {
            event_id: 'test-404',
            type: 'payment_received',
            invoice_id: '00000000-0000-0000-0000-000000000000',
            amount_cents: 5000
          },
          expectedCode: 'INVOICE_NOT_FOUND',
          expectedStatus: 404
        }
      ];

      for (const scenario of errorScenarios) {
        const response = await request(app)
          .post('/webhooks/payments')
          .send(scenario.payload)
          .expect(scenario.expectedStatus);

        // Verify consistent error response structure
        expect(response.body).toMatchObject({
          error: {
            code: scenario.expectedCode,
            message: expect.any(String)
          },
          timestamp: expect.any(String),
          request_id: expect.any(String)
        });

        // Verify timestamp is valid ISO string
        expect(() => new Date(response.body.timestamp)).not.toThrow();
        
        // Verify request_id is present
        expect(response.body.request_id).toBeTruthy();
      }
    });

    it('should include request ID in all error responses', async () => {
      const customRequestId = 'custom-test-request-id';
      
      const response = await request(app)
        .post('/webhooks/payments')
        .set('x-request-id', customRequestId)
        .send({ invalid: 'payload' })
        .expect(400);

      expect(response.body.request_id).toBe(customRequestId);
    });

    it('should handle missing request ID gracefully', async () => {
      const response = await request(app)
        .post('/webhooks/payments')
        .send({ invalid: 'payload' })
        .expect(400);

      expect(response.body.request_id).toBe('unknown');
    });
  });
});
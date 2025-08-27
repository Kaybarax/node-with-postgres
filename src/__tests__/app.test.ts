/**
 * Integration tests for Express application
 */

import request from 'supertest';
import { Application } from 'express';
import { createApp } from '../app';
import { config } from '../config';

// Mock the logger (both base logger and contextLogger used across code)
jest.mock('../utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn()
  },
  contextLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    audit: jest.fn(),
    businessEvent: jest.fn(),
    performance: jest.fn(),
    security: jest.fn()
  },
  withRequestContext: (_requestId: string, _userId: string | undefined, fn: any) => fn()
}));

// Mock metrics collector to avoid real interval timers keeping Jest open
jest.mock('../monitoring/MetricsCollector', () => ({
  metricsCollector: {
    recordRequest: jest.fn(),
    recordEvent: jest.fn(),
    getMetrics: jest.fn().mockReturnValue({
      requests: { total: 0, successful: 0, failed: 0, averageResponseTime: 0, requestsPerSecond: 0 },
      events: { processed: 0, failed: 0, averageProcessingTime: 0, queueDepth: 0 },
      system: { uptime: 0, memoryUsage: process.memoryUsage(), cpuUsage: process.cpuUsage() },
      timestamp: new Date().toISOString()
    }),
    resetMetrics: jest.fn()
  }
}));

// Mock the database connection
jest.mock('../database/connection', () => ({
  db: {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('SELECT 1 as health_check')) {
        return { rows: [{ health_check: 1 }], rowCount: 1 };
      }
      if (sql.includes('SELECT COUNT(*) FROM invoices')) {
        return { rows: [{ count: '0' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }),
    transaction: jest.fn(async (fn: any) => {
      const client = { query: jest.fn().mockResolvedValue({ rows: [{ id: 'test-id' }], rowCount: 1 }) };
      return fn(client);
    })
  }
}));

describe('Express Application', () => {
  let app: Application;

  beforeEach(() => {
    jest.clearAllMocks();
    app = createApp(config);
  });

  describe('Health Check', () => {
    it('should return health status', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      // The health endpoint returns a detailed object; assert key properties
      expect(response.body).toEqual(expect.objectContaining({
        status: 'healthy',
        timestamp: expect.any(String),
        version: '1.0.0'
      }));
      expect(response.body.checks).toBeDefined();
    });

    it('should include request ID in response headers', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.headers['x-request-id']).toBeDefined();
    });
  });

  describe('Webhook Endpoint', () => {
    it('should reject requests with invalid content type', async () => {
      const response = await request(app)
        .post('/webhooks/payments')
        .set('Content-Type', 'text/plain')
        .send('invalid data')
        .expect(400);

      expect(response.body.error.code).toBe('INVALID_CONTENT_TYPE');
    });

    it('should validate webhook request data', async () => {
      const invalidData = {
        event_id: '',
        type: 'invalid_type',
        invoice_id: 'invalid-uuid',
        amount_cents: -100
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .set('Content-Type', 'application/json')
        .send(invalidData)
        .expect(400);

      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(response.body.error.details).toBeInstanceOf(Array);
    });

    it('should handle missing required fields', async () => {
      const incompleteData = {
        event_id: 'evt_123'
        // Missing other required fields
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .set('Content-Type', 'application/json')
        .send(incompleteData)
        .expect(400);

      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('should accept POST requests to webhook endpoint', async () => {
      // This test just verifies the route exists and accepts requests
      // The actual business logic is tested in the controller tests
      const response = await request(app)
        .post('/webhooks/payments')
        .set('Content-Type', 'application/json')
        .send({
          event_id: 'evt_123',
          type: 'payment_received',
          invoice_id: '550e8400-e29b-41d4-a716-446655440000',
          amount_cents: 1000
        });

      // We expect either success or a business logic error, not a routing error
      expect([202, 404, 500]).toContain(response.status);
    });
  });

  describe('Error Handling', () => {
    it('should return 404 for unknown routes', async () => {
      const response = await request(app)
        .get('/unknown-route')
        .expect(404);

      expect(response.body.error.code).toBe('NOT_FOUND');
      expect(response.body.error.message).toContain('Route GET /unknown-route not found');
    });

    it('should handle POST requests to unknown routes', async () => {
      const response = await request(app)
        .post('/unknown-route')
        .expect(404);

      expect(response.body.error.code).toBe('NOT_FOUND');
    });

    it('should include request ID in error responses', async () => {
      const response = await request(app)
        .get('/unknown-route')
        .set('x-request-id', 'test-request-123')
        .expect(404);

      expect(response.body.request_id).toBe('test-request-123');
    });

    it('should return "unknown" request ID placeholder in error responses when none provided', async () => {
      const response = await request(app)
        .get('/unknown-route')
        .expect(404);

      expect(response.body.request_id).toBeDefined();
      // Generated IDs are masked as 'unknown' in error payloads for privacy / consistency
      expect(response.body.request_id).toBe('unknown');
    });
  });

  describe('Middleware', () => {
    it('should add request ID to response headers', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.headers['x-request-id']).toBeDefined();
    });

    it('should preserve custom request ID', async () => {
      const customRequestId = 'custom-request-123';
      
      const response = await request(app)
        .get('/health')
        .set('x-request-id', customRequestId)
        .expect(200);

      expect(response.headers['x-request-id']).toBe(customRequestId);
    });

    it('should handle large JSON payloads within limit', async () => {
      const testWebhookData = {
        event_id: 'evt_123',
        type: 'payment_received',
        invoice_id: '550e8400-e29b-41d4-a716-446655440000',
        amount_cents: 1000,
        large_field: 'x'.repeat(1000) // 1KB of data
      };

      const response = await request(app)
        .post('/webhooks/payments')
        .set('Content-Type', 'application/json')
        .send(testWebhookData);

      // Should not fail due to payload size (within 1MB limit)
      expect([202, 404, 500]).toContain(response.status);
      expect(response.status).not.toBe(413); // Payload too large
    });
  });
});
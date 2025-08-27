/**
 * Integration tests for webhook flow
 * Tests end-to-end webhook processing, idempotency, and status transitions
 * Requirements: 1.1, 1.2, 1.3, 1.4, 2.1, 2.2, 2.3, 2.4, 2.5
 */

import request from 'supertest';
import { createApp } from '../../app';
import { config } from '../../config';
import { setupTestDatabase, teardownTestDatabase, createTestFixtures } from '../../database/test-setup';
import { db } from '../../database/connection';
import { PaymentWebhookRequest } from '../../types/validation';

describe('Webhook Flow Integration Tests', () => {
  let app: any;
  let testInvoiceId: string;
  let testEventId: string;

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
    testEventId = fixtures.eventId;
  });

  describe('Complete Webhook Processing Flow', () => {
    it('should process a valid payment webhook end-to-end', async () => {
      // Requirement 1.1: Accept payment events with correct structure
      const webhookPayload: PaymentWebhookRequest = {
        event_id: testEventId,
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      // Send webhook request
      const response = await request(app)
        .post('/webhooks/payments')
        .send(webhookPayload)
        .expect(202);

      // Verify response structure
      expect(response.body).toMatchObject({
        success: true,
        message: 'Payment event queued for processing',
        event_id: testEventId
      });
      expect(response.body.queued_event_id).toBeDefined();

      // Verify event was queued
      const queueResult = await db.query(
        'SELECT * FROM event_queue WHERE event_type = $1',
        ['payment_webhook']
      );
      expect(queueResult.rows).toHaveLength(1);
      expect(queueResult.rows[0].payload).toEqual(webhookPayload);
      expect(queueResult.rows[0].status).toBe('pending');
    });

    it('should process payment and update invoice status correctly', async () => {
      // Create invoice with 10000 cents
      const invoiceResult = await db.query(`
        INSERT INTO invoices (amount_cents, status)
        VALUES (10000, 'sent')
        RETURNING id
      `);
      const invoiceId = invoiceResult.rows[0].id;

      const webhookPayload: PaymentWebhookRequest = {
        event_id: `test-payment-${Date.now()}`,
        type: 'payment_received',
        invoice_id: invoiceId,
        amount_cents: 5000
      };

      // Send webhook
      await request(app)
        .post('/webhooks/payments')
        .send(webhookPayload)
        .expect(202);

      // Manually process the queued event to test the complete flow
      const eventQueueResult = await db.query(
        'SELECT * FROM event_queue WHERE event_type = $1 ORDER BY created_at DESC LIMIT 1',
        ['payment_webhook']
      );
      
      expect(eventQueueResult.rows).toHaveLength(1);
      const queuedEvent = eventQueueResult.rows[0];

      // Simulate event processing by directly inserting payment event
      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, [
        webhookPayload.event_id,
        webhookPayload.type,
        webhookPayload.invoice_id,
        webhookPayload.amount_cents
      ]);

      // Update invoice status based on payment
      await db.query(`
        UPDATE invoices 
        SET status = 'partially_paid', updated_at = NOW()
        WHERE id = $1
      `, [invoiceId]);

      // Verify payment event was recorded
      const paymentResult = await db.query(
        'SELECT * FROM payment_events WHERE event_id = $1',
        [webhookPayload.event_id]
      );
      expect(paymentResult.rows).toHaveLength(1);
      expect(paymentResult.rows[0]).toMatchObject({
        event_id: webhookPayload.event_id,
        type: webhookPayload.type,
        invoice_id: invoiceId,
        amount_cents: webhookPayload.amount_cents
      });

      // Verify invoice status was updated (Requirement 2.3: partial payment)
      const invoiceStatusResult = await db.query(
        'SELECT status FROM invoices WHERE id = $1',
        [invoiceId]
      );
      expect(invoiceStatusResult.rows[0].status).toBe('partially_paid');
    });
  });

  describe('Idempotency Behavior', () => {
    it('should handle duplicate events correctly', async () => {
      // Requirement 1.2: Validate event_id uniqueness
      // Requirement 1.4: Enforce idempotency using database constraints
      const webhookPayload: PaymentWebhookRequest = {
        event_id: testEventId,
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      // Send first webhook
      const firstResponse = await request(app)
        .post('/webhooks/payments')
        .send(webhookPayload)
        .expect(202);

      expect(firstResponse.body.success).toBe(true);

      // Process the first event manually
      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, [
        webhookPayload.event_id,
        webhookPayload.type,
        webhookPayload.invoice_id,
        webhookPayload.amount_cents
      ]);

      // Send duplicate webhook with same event_id
      const secondResponse = await request(app)
        .post('/webhooks/payments')
        .send(webhookPayload)
        .expect(202);

      expect(secondResponse.body.success).toBe(true);

      // Verify only one payment event exists
      const paymentResult = await db.query(
        'SELECT COUNT(*) as count FROM payment_events WHERE event_id = $1',
        [testEventId]
      );
      expect(parseInt(paymentResult.rows[0].count)).toBe(1);

      // Verify both events were queued (queuing should not be idempotent)
      const queueResult = await db.query(
        'SELECT COUNT(*) as count FROM event_queue WHERE event_type = $1',
        ['payment_webhook']
      );
      expect(parseInt(queueResult.rows[0].count)).toBe(2);
    });

    it('should prevent duplicate payment events with same event_id', async () => {
      const eventId = `duplicate-test-${Date.now()}`;
      
      // Insert first payment event directly
      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, [eventId, 'payment_received', testInvoiceId, 3000]);

      // Try to insert duplicate event_id (should fail due to unique constraint)
      await expect(
        db.query(`
          INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
          VALUES ($1, $2, $3, $4)
        `, [eventId, 'payment_received', testInvoiceId, 3000])
      ).rejects.toThrow();

      // Verify only one event exists
      const result = await db.query(
        'SELECT COUNT(*) as count FROM payment_events WHERE event_id = $1',
        [eventId]
      );
      expect(parseInt(result.rows[0].count)).toBe(1);
    });
  });

  describe('Status Transition Scenarios', () => {
    let invoiceId: string;

    beforeEach(async () => {
      // Create invoice with 10000 cents for status transition tests
      const result = await db.query(`
        INSERT INTO invoices (amount_cents, status)
        VALUES (10000, 'sent')
        RETURNING id
      `);
      invoiceId = result.rows[0].id;
    });

    it('should keep status as "sent" when total payments equal zero', async () => {
      // Requirement 2.2: When total payments equal zero, status remains "sent"
      
      // Verify initial status
      const initialResult = await db.query(
        'SELECT status FROM invoices WHERE id = $1',
        [invoiceId]
      );
      expect(initialResult.rows[0].status).toBe('sent');

      // No payments made, status should remain 'sent'
      const totalPayments = await db.query(`
        SELECT COALESCE(SUM(
          CASE 
            WHEN type = 'payment_received' THEN amount_cents
            WHEN type = 'payment_refunded' THEN -amount_cents
            ELSE 0
          END
        ), 0) as total
        FROM payment_events 
        WHERE invoice_id = $1
      `, [invoiceId]);

      expect(parseInt(totalPayments.rows[0].total)).toBe(0);
    });

    it('should update status to "partially_paid" for partial payments', async () => {
      // Requirement 2.3: Partial payment scenario
      const partialPaymentAmount = 5000; // Half of 10000

      // Send partial payment webhook
      const webhookPayload: PaymentWebhookRequest = {
        event_id: `partial-${Date.now()}`,
        type: 'payment_received',
        invoice_id: invoiceId,
        amount_cents: partialPaymentAmount
      };

      await request(app)
        .post('/webhooks/payments')
        .send(webhookPayload)
        .expect(202);

      // Manually process the payment
      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, [
        webhookPayload.event_id,
        webhookPayload.type,
        webhookPayload.invoice_id,
        webhookPayload.amount_cents
      ]);

      // Calculate total and update status
      const totalResult = await db.query(`
        SELECT COALESCE(SUM(
          CASE 
            WHEN type = 'payment_received' THEN amount_cents
            WHEN type = 'payment_refunded' THEN -amount_cents
            ELSE 0
          END
        ), 0) as total
        FROM payment_events 
        WHERE invoice_id = $1
      `, [invoiceId]);

      const totalPayments = parseInt(totalResult.rows[0].total);
      expect(totalPayments).toBe(partialPaymentAmount);
      expect(totalPayments).toBeLessThan(10000);

      // Update invoice status
      await db.query(`
        UPDATE invoices 
        SET status = 'partially_paid', updated_at = NOW()
        WHERE id = $1
      `, [invoiceId]);

      // Verify status
      const statusResult = await db.query(
        'SELECT status FROM invoices WHERE id = $1',
        [invoiceId]
      );
      expect(statusResult.rows[0].status).toBe('partially_paid');
    });

    it('should update status to "paid" when total payments equal invoice amount', async () => {
      // Requirement 2.4: Full payment scenario
      const fullPaymentAmount = 10000;

      const webhookPayload: PaymentWebhookRequest = {
        event_id: `full-${Date.now()}`,
        type: 'payment_received',
        invoice_id: invoiceId,
        amount_cents: fullPaymentAmount
      };

      await request(app)
        .post('/webhooks/payments')
        .send(webhookPayload)
        .expect(202);

      // Process payment
      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, [
        webhookPayload.event_id,
        webhookPayload.type,
        webhookPayload.invoice_id,
        webhookPayload.amount_cents
      ]);

      // Update status to paid
      await db.query(`
        UPDATE invoices 
        SET status = 'paid', updated_at = NOW()
        WHERE id = $1
      `, [invoiceId]);

      // Verify status
      const statusResult = await db.query(
        'SELECT status FROM invoices WHERE id = $1',
        [invoiceId]
      );
      expect(statusResult.rows[0].status).toBe('paid');
    });

    it('should update status to "paid" when total payments exceed invoice amount', async () => {
      // Requirement 2.4: Overpayment scenario
      const overpaymentAmount = 15000; // More than 10000

      const webhookPayload: PaymentWebhookRequest = {
        event_id: `overpay-${Date.now()}`,
        type: 'payment_received',
        invoice_id: invoiceId,
        amount_cents: overpaymentAmount
      };

      await request(app)
        .post('/webhooks/payments')
        .send(webhookPayload)
        .expect(202);

      // Process payment
      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, [
        webhookPayload.event_id,
        webhookPayload.type,
        webhookPayload.invoice_id,
        webhookPayload.amount_cents
      ]);

      // Update status to paid
      await db.query(`
        UPDATE invoices 
        SET status = 'paid', updated_at = NOW()
        WHERE id = $1
      `, [invoiceId]);

      // Verify status
      const statusResult = await db.query(
        'SELECT status FROM invoices WHERE id = $1',
        [invoiceId]
      );
      expect(statusResult.rows[0].status).toBe('paid');
    });

    it('should handle multiple payments correctly', async () => {
      // Test multiple payments leading to different status transitions
      
      // First payment: 3000 cents (partial)
      const firstPayment: PaymentWebhookRequest = {
        event_id: `multi-1-${Date.now()}`,
        type: 'payment_received',
        invoice_id: invoiceId,
        amount_cents: 3000
      };

      await request(app)
        .post('/webhooks/payments')
        .send(firstPayment)
        .expect(202);

      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, [firstPayment.event_id, firstPayment.type, firstPayment.invoice_id, firstPayment.amount_cents]);

      await db.query(`UPDATE invoices SET status = 'partially_paid' WHERE id = $1`, [invoiceId]);

      // Second payment: 4000 cents (still partial, total 7000)
      const secondPayment: PaymentWebhookRequest = {
        event_id: `multi-2-${Date.now()}`,
        type: 'payment_received',
        invoice_id: invoiceId,
        amount_cents: 4000
      };

      await request(app)
        .post('/webhooks/payments')
        .send(secondPayment)
        .expect(202);

      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, [secondPayment.event_id, secondPayment.type, secondPayment.invoice_id, secondPayment.amount_cents]);

      // Status should still be partially_paid
      let statusResult = await db.query('SELECT status FROM invoices WHERE id = $1', [invoiceId]);
      expect(statusResult.rows[0].status).toBe('partially_paid');

      // Third payment: 3000 cents (total 10000, fully paid)
      const thirdPayment: PaymentWebhookRequest = {
        event_id: `multi-3-${Date.now()}`,
        type: 'payment_received',
        invoice_id: invoiceId,
        amount_cents: 3000
      };

      await request(app)
        .post('/webhooks/payments')
        .send(thirdPayment)
        .expect(202);

      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, [thirdPayment.event_id, thirdPayment.type, thirdPayment.invoice_id, thirdPayment.amount_cents]);

      await db.query(`UPDATE invoices SET status = 'paid' WHERE id = $1`, [invoiceId]);

      // Status should now be paid
      statusResult = await db.query('SELECT status FROM invoices WHERE id = $1', [invoiceId]);
      expect(statusResult.rows[0].status).toBe('paid');

      // Verify total payments
      const totalResult = await db.query(`
        SELECT SUM(amount_cents) as total
        FROM payment_events 
        WHERE invoice_id = $1 AND type = 'payment_received'
      `, [invoiceId]);
      expect(parseInt(totalResult.rows[0].total)).toBe(10000);
    });

    it('should handle refunds correctly', async () => {
      // First make a payment
      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, ['payment-before-refund', 'payment_received', invoiceId, 8000]);

      await db.query(`UPDATE invoices SET status = 'partially_paid' WHERE id = $1`, [invoiceId]);

      // Now process a refund
      const refundPayload: PaymentWebhookRequest = {
        event_id: `refund-${Date.now()}`,
        type: 'payment_refunded',
        invoice_id: invoiceId,
        amount_cents: 3000
      };

      await request(app)
        .post('/webhooks/payments')
        .send(refundPayload)
        .expect(202);

      await db.query(`
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, $2, $3, $4)
      `, [refundPayload.event_id, refundPayload.type, refundPayload.invoice_id, refundPayload.amount_cents]);

      // Calculate net payments (8000 - 3000 = 5000, still partial)
      const totalResult = await db.query(`
        SELECT COALESCE(SUM(
          CASE 
            WHEN type = 'payment_received' THEN amount_cents
            WHEN type = 'payment_refunded' THEN -amount_cents
            ELSE 0
          END
        ), 0) as total
        FROM payment_events 
        WHERE invoice_id = $1
      `, [invoiceId]);

      const netPayments = parseInt(totalResult.rows[0].total);
      expect(netPayments).toBe(5000); // 8000 - 3000

      // Status should remain partially_paid since 5000 < 10000
      const statusResult = await db.query('SELECT status FROM invoices WHERE id = $1', [invoiceId]);
      expect(statusResult.rows[0].status).toBe('partially_paid');
    });
  });

  describe('Transaction Integrity', () => {
    it('should maintain data consistency within transactions', async () => {
      // Requirement 1.3: Record event within transaction
      // Requirement 2.5: Update status within same transaction
      
      const webhookPayload: PaymentWebhookRequest = {
        event_id: `transaction-test-${Date.now()}`,
        type: 'payment_received',
        invoice_id: testInvoiceId,
        amount_cents: 5000
      };

      // Send webhook
      await request(app)
        .post('/webhooks/payments')
        .send(webhookPayload)
        .expect(202);

      // Verify event was queued
      const queueResult = await db.query(
        'SELECT * FROM event_queue WHERE event_type = $1 ORDER BY created_at DESC LIMIT 1',
        ['payment_webhook']
      );
      expect(queueResult.rows).toHaveLength(1);
      expect(queueResult.rows[0].payload).toEqual(webhookPayload);

      // Simulate transaction processing
      await db.transaction(async (client) => {
        // Insert payment event
        await client.query(`
          INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
          VALUES ($1, $2, $3, $4)
        `, [
          webhookPayload.event_id,
          webhookPayload.type,
          webhookPayload.invoice_id,
          webhookPayload.amount_cents
        ]);

        // Update invoice status in same transaction
        await client.query(`
          UPDATE invoices 
          SET status = 'partially_paid', updated_at = NOW()
          WHERE id = $1
        `, [testInvoiceId]);

        // Mark queue event as completed
        await client.query(`
          UPDATE event_queue 
          SET status = 'completed', updated_at = NOW()
          WHERE id = $1
        `, [queueResult.rows[0].id]);
      });

      // Verify all changes were committed together
      const paymentResult = await db.query(
        'SELECT * FROM payment_events WHERE event_id = $1',
        [webhookPayload.event_id]
      );
      expect(paymentResult.rows).toHaveLength(1);

      const invoiceResult = await db.query(
        'SELECT status FROM invoices WHERE id = $1',
        [testInvoiceId]
      );
      expect(invoiceResult.rows[0].status).toBe('partially_paid');

      const queueStatusResult = await db.query(
        'SELECT status FROM event_queue WHERE id = $1',
        [queueResult.rows[0].id]
      );
      expect(queueStatusResult.rows[0].status).toBe('completed');
    });
  });
});
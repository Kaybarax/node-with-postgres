/**
 * Integration tests for database functionality
 *
 * These tests require a running PostgreSQL instance.
 * Skip if no database is available by setting SKIP_DB_TESTS=true
 */

import { db } from '../connection';
import { setupTestDatabase, teardownTestDatabase, createTestFixtures } from '../test-setup';

const skipTests = process.env.SKIP_DB_TESTS === 'true' || process.env.CI === 'true';

describe('Database Integration', () => {
  if (skipTests) {
    it.skip('Database tests skipped (no database available)', () => {});
    return;
  }

  beforeAll(async () => {
    try {
      await setupTestDatabase();
    } catch (error) {
      console.warn('Database not available, skipping integration tests');
      return;
    }
  });

  afterAll(async () => {
    try {
      await teardownTestDatabase();
    } catch (error) {
      // Ignore cleanup errors
    }
  });

  it('should create and query invoices', async () => {
    const result = await db.query(`
      INSERT INTO invoices (amount_cents, status)
      VALUES (10000, 'sent')
      RETURNING id, amount_cents, status
    `);

    expect(result.rows[0]).toMatchObject({
      amount_cents: 10000,
      status: 'sent',
    });
    expect(result.rows[0].id).toBeDefined();
  });

  it('should enforce invoice constraints', async () => {
    // Test positive amount constraint
    await expect(db.query(`INSERT INTO invoices (amount_cents) VALUES (-100)`)).rejects.toThrow();

    // Test valid status constraint
    await expect(
      db.query(`INSERT INTO invoices (amount_cents, status) VALUES (100, 'invalid_status')`),
    ).rejects.toThrow();
  });

  it('should create payment events with foreign key', async () => {
    const { invoiceId, eventId } = await createTestFixtures();

    const result = await db.query(
      `
      INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
      VALUES ($1, 'payment_received', $2, 5000)
      RETURNING *
    `,
      [eventId, invoiceId],
    );

    expect(result.rows[0]).toMatchObject({
      event_id: eventId,
      type: 'payment_received',
      invoice_id: invoiceId,
      amount_cents: 5000,
    });
  });

  it('should enforce payment event constraints', async () => {
    const { invoiceId } = await createTestFixtures();

    // Test unique event_id constraint
    const eventId = `duplicate-test-${Date.now()}`;

    await db.query(
      `
      INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
      VALUES ($1, 'payment_received', $2, 1000)
    `,
      [eventId, invoiceId],
    );

    // Second insert with same event_id should fail
    await expect(
      db.query(
        `
        INSERT INTO payment_events (event_id, type, invoice_id, amount_cents)
        VALUES ($1, 'payment_received', $2, 2000)
      `,
        [eventId, invoiceId],
      ),
    ).rejects.toThrow();
  });

  it('should manage event queue', async () => {
    const payload = { test: 'data', amount: 1000 };

    const result = await db.query(
      `
      INSERT INTO event_queue (event_type, payload)
      VALUES ('payment_received', $1)
      RETURNING *
    `,
      [JSON.stringify(payload)],
    );

    expect(result.rows[0]).toMatchObject({
      event_type: 'payment_received',
      payload: payload,
      status: 'pending',
      attempts: 0,
    });
  });
});

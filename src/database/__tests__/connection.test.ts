import { db } from '../connection';
import { setupTestDatabase, teardownTestDatabase, getTestDatabaseConfig } from '../test-setup';

describe('Database Connection', () => {
  beforeAll(async () => {
    await setupTestDatabase();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it('should connect to the database successfully', async () => {
    const result = await db.query('SELECT 1 as test');
    expect(result.rows[0].test).toBe(1);
  });

  it('should execute transactions correctly', async () => {
    const result = await db.transaction(async (client) => {
      const insertResult = await client.query(
        'INSERT INTO invoices (amount_cents, status) VALUES ($1, $2) RETURNING id',
        [5000, 'sent']
      );
      return insertResult.rows[0];
    });

    expect(result.id).toBeDefined();
    
    // Verify the invoice was created
    const checkResult = await db.query('SELECT * FROM invoices WHERE id = $1', [result.id]);
    expect(checkResult.rows[0].amount_cents).toBe(5000);
    expect(checkResult.rows[0].status).toBe('sent');
  });

  it('should rollback transactions on error', async () => {
    const initialCount = await db.query('SELECT COUNT(*) FROM invoices');
    const initialCountValue = parseInt(initialCount.rows[0].count);

    try {
      await db.transaction(async (client) => {
        await client.query(
          'INSERT INTO invoices (amount_cents, status) VALUES ($1, $2)',
          [3000, 'sent']
        );
        // Force an error
        throw new Error('Test error');
      });
    } catch (error) {
      // Expected error
    }

    // Verify no new invoice was created
    const finalCount = await db.query('SELECT COUNT(*) FROM invoices');
    const finalCountValue = parseInt(finalCount.rows[0].count);
    expect(finalCountValue).toBe(initialCountValue);
  });

  it('should provide pool statistics', () => {
    const stats = db.getPoolStats();
    expect(stats).toBeDefined();
    expect(typeof stats?.totalCount).toBe('number');
    expect(typeof stats?.idleCount).toBe('number');
    expect(typeof stats?.waitingCount).toBe('number');
  });
});
import { db, DatabaseConfig } from './connection';
import { DatabaseMigrator } from './migrator';
import { logger } from '../utils/logger';

/**
 * Get test database configuration
 */
export function getTestDatabaseConfig(): DatabaseConfig {
  return {
    host: process.env.TEST_DB_HOST || 'localhost',
    port: parseInt(process.env.TEST_DB_PORT || '5432', 10),
    database: process.env.TEST_DB_NAME || 'payment_webhook_system_test',
    user: process.env.TEST_DB_USER || 'postgres',
    password: process.env.TEST_DB_PASSWORD || 'postgres',
    ssl: false, // Typically no SSL for test databases
    maxConnections: 5, // Fewer connections for tests
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 1000,
  };
}

/**
 * Setup test database with clean state
 */
export async function setupTestDatabase(): Promise<void> {
  try {
    const config = getTestDatabaseConfig();
    // Attempt to initialize directly; if database missing create it then re-init
    try {
      await db.initialize(config);
    } catch (err) {
      const message = (err as Error).message.toLowerCase();
      if (message.includes('does not exist')) {
        // Create database
        await db.close();
        const adminConfig = { ...config, database: 'postgres' };
        await db.initialize(adminConfig);
        try {
          await db.query(`CREATE DATABASE ${config.database}`);
        } catch (createErr) {
          // Ignore if already exists (race between test suites)
          if (!(createErr as Error).message.toLowerCase().includes('already exists')) {
            throw createErr;
          }
        } finally {
          await db.close();
        }
        // Re-initialize to test DB
        await db.initialize(config);
      } else {
        throw err;
      }
    }

    // Run migrations BEFORE truncating (tables may not exist yet)
    const migrator = new DatabaseMigrator();
    await migrator.migrate();

    // Clean existing data after migrations for a pristine state
    await db.query('TRUNCATE TABLE payment_events, event_queue, invoices RESTART IDENTITY CASCADE');

    logger.info('Test database setup completed');
  } catch (error) {
    logger.error('Test database setup failed', { error: (error as Error).message });
    throw error;
  }
}

/**
 * Teardown test database
 */
export async function teardownTestDatabase(): Promise<void> {
  try {
    // Clean all data
    await db.query('TRUNCATE TABLE payment_events CASCADE');
    await db.query('TRUNCATE TABLE event_queue CASCADE');
    await db.query('TRUNCATE TABLE invoices CASCADE');
    
    // Close connection
    await db.close();
    
    logger.info('Test database teardown completed');
  } catch (error) {
    logger.error('Test database teardown failed', { error: (error as Error).message });
    // Don't throw here to avoid masking test failures
  }
}

/**
 * Create test data fixtures
 */
export async function createTestFixtures(): Promise<{
  invoiceId: string;
  eventId: string;
}> {
  // Create a test invoice
  const invoiceResult = await db.query(`
    INSERT INTO invoices (amount_cents, status)
    VALUES (10000, 'sent')
    RETURNING id
  `);
  
  const invoiceId = invoiceResult.rows[0].id;
  const eventId = `test-event-${Date.now()}`;

  return { invoiceId, eventId };
}
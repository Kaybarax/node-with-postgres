import { DatabaseMigrator } from '../migrator';
import { setupTestDatabase, teardownTestDatabase } from '../test-setup';
import { db } from '../connection';

describe('Database Migrator', () => {
  let migrator: DatabaseMigrator;

  beforeAll(async () => {
    await setupTestDatabase();
    migrator = new DatabaseMigrator();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  it('should get migration status correctly', async () => {
    const status = await migrator.getStatus();
    
    expect(status).toBeDefined();
    expect(Array.isArray(status.executed)).toBe(true);
    expect(Array.isArray(status.pending)).toBe(true);
    expect(typeof status.total).toBe('number');
    expect(status.total).toBe(status.executed.length + status.pending.length);
  });

  it('should verify all tables exist after migration', async () => {
    // Check that all expected tables exist
    const tablesResult = await db.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `);
    
    const tableNames = tablesResult.rows.map((row: any) => row.table_name);
    
    expect(tableNames).toContain('invoices');
    expect(tableNames).toContain('payment_events');
    expect(tableNames).toContain('event_queue');
    expect(tableNames).toContain('schema_migrations');
  });

  it('should verify table constraints and indexes', async () => {
    // Check invoices table constraints
    const invoicesConstraints = await db.query(`
      SELECT constraint_name, constraint_type 
      FROM information_schema.table_constraints 
      WHERE table_name = 'invoices'
    `);
    
    const constraintTypes = invoicesConstraints.rows.map((row: any) => row.constraint_type);
    expect(constraintTypes).toContain('PRIMARY KEY');
    expect(constraintTypes).toContain('CHECK');

    // Check payment_events foreign key
    const paymentEventsConstraints = await db.query(`
      SELECT constraint_name, constraint_type 
      FROM information_schema.table_constraints 
      WHERE table_name = 'payment_events'
    `);
    
    const paymentConstraintTypes = paymentEventsConstraints.rows.map((row: any) => row.constraint_type);
    expect(paymentConstraintTypes).toContain('FOREIGN KEY');
    expect(paymentConstraintTypes).toContain('UNIQUE');
  });
});
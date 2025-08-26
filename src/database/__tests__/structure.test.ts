import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

describe('Database Structure', () => {
  const migrationsPath = join(__dirname, '../migrations');

  it('should have all required migration files', () => {
    const expectedMigrations = [
      '001_create_invoices_table.sql',
      '002_create_payment_events_table.sql',
      '003_create_event_queue_table.sql'
    ];

    expectedMigrations.forEach(filename => {
      const filePath = join(migrationsPath, filename);
      expect(existsSync(filePath)).toBe(true);
    });
  });

  it('should have valid SQL in migration files', () => {
    const migrationFiles = [
      '001_create_invoices_table.sql',
      '002_create_payment_events_table.sql',
      '003_create_event_queue_table.sql'
    ];

    migrationFiles.forEach(filename => {
      const filePath = join(migrationsPath, filename);
      const content = readFileSync(filePath, 'utf8');
      
      // Basic SQL validation
      expect(content).toContain('CREATE TABLE');
      expect(content.trim()).not.toBe('');
    });
  });

  it('should have invoices table with correct structure', () => {
    const content = readFileSync(join(migrationsPath, '001_create_invoices_table.sql'), 'utf8');
    
    expect(content).toContain('CREATE TABLE IF NOT EXISTS invoices');
    expect(content).toContain('id UUID PRIMARY KEY');
    expect(content).toContain('amount_cents INTEGER NOT NULL');
    expect(content).toContain('status VARCHAR(20)');
    expect(content).toContain('CHECK (amount_cents > 0)');
    expect(content).toContain("CHECK (status IN ('sent', 'partially_paid', 'paid'))");
  });

  it('should have payment_events table with correct structure', () => {
    const content = readFileSync(join(migrationsPath, '002_create_payment_events_table.sql'), 'utf8');
    
    expect(content).toContain('CREATE TABLE IF NOT EXISTS payment_events');
    expect(content).toContain('event_id VARCHAR(255) UNIQUE NOT NULL');
    expect(content).toContain('REFERENCES invoices(id)');
    expect(content).toContain("CHECK (type IN ('payment_received', 'payment_refunded'))");
    expect(content).toContain('CREATE INDEX');
  });

  it('should have event_queue table with correct structure', () => {
    const content = readFileSync(join(migrationsPath, '003_create_event_queue_table.sql'), 'utf8');
    
    expect(content).toContain('CREATE TABLE IF NOT EXISTS event_queue');
    expect(content).toContain('payload JSONB NOT NULL');
    expect(content).toContain("CHECK (status IN ('pending', 'processing', 'completed', 'failed'))");
    expect(content).toContain('CREATE INDEX');
  });
});
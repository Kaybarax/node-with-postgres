#!/usr/bin/env ts-node

import { initializeDatabase, closeDatabase, getDatabaseConfig } from '../src/database/init';
import { DatabaseMigrator } from '../src/database/migrator';
import { db } from '../src/database/connection';
import { logger } from '../src/utils/logger';

async function runMigrations() {
  try {
    const config = getDatabaseConfig();
    await db.initialize(config);

    const migrator = new DatabaseMigrator();
    
    // Get migration status
    const status = await migrator.getStatus();
    
    console.log('\n=== Migration Status ===');
    console.log(`Total migrations: ${status.total}`);
    console.log(`Executed: ${status.executed.length}`);
    console.log(`Pending: ${status.pending.length}`);
    
    if (status.executed.length > 0) {
      console.log('\nExecuted migrations:');
      status.executed.forEach(id => console.log(`  ✓ ${id}`));
    }
    
    if (status.pending.length > 0) {
      console.log('\nPending migrations:');
      status.pending.forEach(id => console.log(`  • ${id}`));
      
      console.log('\nRunning pending migrations...');
      await migrator.migrate();
      console.log('✓ All migrations completed successfully');
    } else {
      console.log('\n✓ Database is up to date');
    }
    
  } catch (error) {
    logger.error('Migration script failed', { error: (error as Error).message });
    console.error('Migration failed:', (error as Error).message);
    process.exit(1);
  } finally {
    await closeDatabase();
  }
}

// Run if called directly
if (require.main === module) {
  runMigrations();
}
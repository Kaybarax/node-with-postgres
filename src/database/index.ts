// Database connection and utilities
export { db, DatabaseConfig } from './connection';
export { DatabaseMigrator, Migration } from './migrator';
export { 
  initializeDatabase, 
  closeDatabase, 
  checkDatabaseHealth, 
  getDatabaseConfig 
} from './init';
export { 
  setupTestDatabase, 
  teardownTestDatabase, 
  createTestFixtures, 
  getTestDatabaseConfig 
} from './test-setup';
import { db, DatabaseConfig } from './connection';
import { DatabaseMigrator } from './migrator';
import { logger } from '../utils/logger';

/**
 * Get database configuration from environment variables
 */
export function getDatabaseConfig(): DatabaseConfig {
  return {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'payment_webhook_system',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    ssl: process.env.DB_SSL === 'true',
    maxConnections: parseInt(process.env.DB_MAX_CONNECTIONS || '20', 10),
    idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT || '30000', 10),
    connectionTimeoutMillis: parseInt(process.env.DB_CONNECTION_TIMEOUT || '2000', 10),
  };
}

/**
 * Initialize database connection and run migrations
 */
export async function initializeDatabase(): Promise<void> {
  try {
    const config = getDatabaseConfig();
    
    logger.info('Initializing database connection', {
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
    });

    // Initialize connection pool
    await db.initialize(config);

    // Run migrations
    const migrator = new DatabaseMigrator();
    await migrator.migrate();

    logger.info('Database initialization completed successfully');
  } catch (error) {
    logger.error('Database initialization failed', { error: (error as Error).message });
    throw error;
  }
}

/**
 * Close database connection
 */
export async function closeDatabase(): Promise<void> {
  await db.close();
}

/**
 * Health check for database connection
 */
export async function checkDatabaseHealth(): Promise<{
  status: 'healthy' | 'unhealthy';
  details: any;
}> {
  try {
    const result = await db.query('SELECT 1 as health_check');
    const poolStats = db.getPoolStats();
    
    return {
      status: 'healthy',
      details: {
        connected: true,
        poolStats,
        timestamp: new Date().toISOString(),
      },
    };
  } catch (error) {
    return {
      status: 'unhealthy',
      details: {
        connected: false,
        error: (error as Error).message,
        timestamp: new Date().toISOString(),
      },
    };
  }
}
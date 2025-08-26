import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { db } from './connection';
import { logger } from '../utils/logger';

export interface Migration {
  id: string;
  filename: string;
  sql: string;
}

export class DatabaseMigrator {
  private migrationsPath: string;

  constructor(migrationsPath: string = join(__dirname, 'migrations')) {
    this.migrationsPath = migrationsPath;
  }

  /**
   * Create migrations tracking table if it doesn't exist
   */
  private async createMigrationsTable(): Promise<void> {
    const sql = `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id VARCHAR(255) PRIMARY KEY,
        filename VARCHAR(255) NOT NULL,
        executed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `;
    
    await db.query(sql);
    logger.info('Migrations table created or verified');
  }

  /**
   * Get list of executed migrations
   */
  private async getExecutedMigrations(): Promise<Set<string>> {
    const result = await db.query('SELECT id FROM schema_migrations ORDER BY id');
    return new Set(result.rows.map((row: any) => row.id));
  }

  /**
   * Load migration files from disk
   */
  private loadMigrations(): Migration[] {
    const files = readdirSync(this.migrationsPath)
      .filter(file => file.endsWith('.sql'))
      .sort();

    return files.map(filename => {
      const id = filename.replace('.sql', '');
      const sql = readFileSync(join(this.migrationsPath, filename), 'utf8');
      
      return { id, filename, sql };
    });
  }

  /**
   * Execute a single migration
   */
  private async executeMigration(migration: Migration): Promise<void> {
    await db.transaction(async (client) => {
      // Execute the migration SQL
      await client.query(migration.sql);
      
      // Record the migration as executed
      await client.query(
        'INSERT INTO schema_migrations (id, filename) VALUES ($1, $2)',
        [migration.id, migration.filename]
      );
      
      logger.info('Migration executed successfully', {
        id: migration.id,
        filename: migration.filename,
      });
    });
  }

  /**
   * Run all pending migrations
   */
  public async migrate(): Promise<void> {
    try {
      await this.createMigrationsTable();
      
      const executedMigrations = await this.getExecutedMigrations();
      const allMigrations = this.loadMigrations();
      
      const pendingMigrations = allMigrations.filter(
        migration => !executedMigrations.has(migration.id)
      );

      if (pendingMigrations.length === 0) {
        logger.info('No pending migrations to execute');
        return;
      }

      logger.info('Executing migrations', {
        pending: pendingMigrations.length,
        total: allMigrations.length,
      });

      for (const migration of pendingMigrations) {
        await this.executeMigration(migration);
      }

      logger.info('All migrations completed successfully', {
        executed: pendingMigrations.length,
      });
    } catch (error) {
      logger.error('Migration failed', { error: (error as Error).message });
      throw error;
    }
  }

  /**
   * Get migration status
   */
  public async getStatus(): Promise<{
    executed: string[];
    pending: string[];
    total: number;
  }> {
    await this.createMigrationsTable();
    
    const executedMigrations = await this.getExecutedMigrations();
    const allMigrations = this.loadMigrations();
    
    const executed = allMigrations
      .filter(m => executedMigrations.has(m.id))
      .map(m => m.id);
    
    const pending = allMigrations
      .filter(m => !executedMigrations.has(m.id))
      .map(m => m.id);

    return {
      executed,
      pending,
      total: allMigrations.length,
    };
  }
}
/**
 * Configuration management for different environments
 */

import { z } from 'zod';
// Load environment variables from .env and environment-specific file if present
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fs = require('fs');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const path = require('path');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const dotenv = require('dotenv');

  // 1. Load base .env (if exists)
  dotenv.config();

  // 2. Overlay environment-specific file (.env.production, .env.staging, etc.)
  const currentEnv = process.env.NODE_ENV || 'development';
  const envFilePath = path.resolve(process.cwd(), `.env.${currentEnv}`);
  if (fs.existsSync(envFilePath)) {
    dotenv.config({ path: envFilePath, override: true });
  }
} catch {
  // Ignore loading errors; configuration validation below will catch missing values
}

// Configuration schema validation
const ConfigSchema = z.object({
  // Application settings
  app: z.object({
    name: z.string().default('payment-webhook-system'),
    version: z.string().default('1.0.0'),
    port: z.number().int().positive().default(3000),
    environment: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  }),

  // Database configuration
  database: z.object({
    host: z.string().default('localhost'),
    port: z.number().int().positive().default(5432),
    name: z.string().min(1),
    user: z.string().min(1),
    password: z.string().min(1),
    ssl: z.boolean().default(false),
    maxConnections: z.number().int().positive().default(20),
    idleTimeout: z.number().int().positive().default(30000),
    connectionTimeout: z.number().int().positive().default(2000),
  }),

  // Test database configuration (optional, used only in test environment)
  testDatabase: z
    .object({
      host: z.string().default('localhost'),
      port: z.number().int().positive().default(5432),
      name: z.string().min(1),
      user: z.string().min(1),
      password: z.string().min(1),
    })
    .optional(),

  // Logging configuration
  logging: z.object({
    level: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
    format: z.enum(['json', 'simple']).default('json'),
  }),

  // Webhook configuration
  webhook: z.object({
    secret: z.string().optional(),
    maxRetries: z.number().int().min(0).default(3),
    retryDelayMs: z.number().int().positive().default(1000),
  }),

  // Event processing configuration
  eventProcessing: z.object({
    maxConcurrentWorkers: z.number().int().positive().default(5),
    pollIntervalMs: z.number().int().positive().default(1000),
    batchSize: z.number().int().positive().default(10),
  }),
});

export type Config = z.infer<typeof ConfigSchema>;

/**
 * Load and validate configuration from environment variables
 */
function loadConfig(): Config {
  const rawConfig = {
    app: {
      name: process.env.APP_NAME || 'payment-webhook-system',
      version: process.env.APP_VERSION || '1.0.0',
      port: parseInt(process.env.PORT || '3000', 10),
      environment: process.env.NODE_ENV || 'development',
    },
    database: {
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432', 10),
      name: process.env.DB_NAME || '',
      user: process.env.DB_USER || '',
      password: process.env.DB_PASSWORD || '',
      ssl: process.env.DB_SSL === 'true',
      maxConnections: parseInt(process.env.DB_MAX_CONNECTIONS || '20', 10),
      idleTimeout: parseInt(process.env.DB_IDLE_TIMEOUT || '30000', 10),
      connectionTimeout: parseInt(process.env.DB_CONNECTION_TIMEOUT || '2000', 10),
    },
    testDatabase:
      process.env.NODE_ENV === 'test'
        ? {
            host: process.env.TEST_DB_HOST || 'localhost',
            port: parseInt(process.env.TEST_DB_PORT || '5432', 10),
            name: process.env.TEST_DB_NAME || '',
            user: process.env.TEST_DB_USER || '',
            password: process.env.TEST_DB_PASSWORD || '',
          }
        : undefined,
    logging: {
      level: process.env.LOG_LEVEL || 'info',
      format: process.env.LOG_FORMAT || 'json',
    },
    webhook: {
      secret: process.env.WEBHOOK_SECRET,
      maxRetries: parseInt(process.env.WEBHOOK_MAX_RETRIES || '3', 10),
      retryDelayMs: parseInt(process.env.WEBHOOK_RETRY_DELAY_MS || '1000', 10),
    },
    eventProcessing: {
      maxConcurrentWorkers: parseInt(process.env.EVENT_MAX_CONCURRENT_WORKERS || '5', 10),
      pollIntervalMs: parseInt(process.env.EVENT_POLL_INTERVAL_MS || '1000', 10),
      batchSize: parseInt(process.env.EVENT_BATCH_SIZE || '10', 10),
    },
  };

  try {
    return ConfigSchema.parse(rawConfig);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const errorMessages = error.issues.map((err: z.ZodIssue) => `${err.path.join('.')}: ${err.message}`);
      throw new Error(`Configuration validation failed:\n${errorMessages.join('\n')}`);
    }
    throw error;
  }
}

/**
 * Get database configuration for the current environment
 */
export function getDatabaseConfig(config: Config): {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl?: boolean;
  maxConnections?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
} {
  // Use test database configuration in test environment if available
  if (config.app.environment === 'test' && config.testDatabase) {
    return {
      host: config.testDatabase.host,
      port: config.testDatabase.port,
      database: config.testDatabase.name,
      user: config.testDatabase.user,
      password: config.testDatabase.password,
      ssl: false, // Typically no SSL for test databases
      maxConnections: 5, // Fewer connections for tests
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 2000,
    };
  }

  // Use main database configuration
  return {
    host: config.database.host,
    port: config.database.port,
    database: config.database.name,
    user: config.database.user,
    password: config.database.password,
    ssl: config.database.ssl,
    maxConnections: config.database.maxConnections,
    idleTimeoutMillis: config.database.idleTimeout,
    connectionTimeoutMillis: config.database.connectionTimeout,
  };
}

// Load and export configuration
export const config = loadConfig();

// Export individual configuration sections for convenience
export const appConfig = config.app;
export const databaseConfig = getDatabaseConfig(config);
export const loggingConfig = config.logging;
export const webhookConfig = config.webhook;
export const eventProcessingConfig = config.eventProcessing;

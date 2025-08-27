/**
 * Main application entry point
 */

import { config, appConfig } from './config';
import { initializeApplication, shutdownApplication } from './app';
import { contextLogger } from './utils/logger';

/**
 * Initialize and start the application
 */
async function main(): Promise<void> {
  try {
    // Log startup information
    contextLogger.info('Starting application', {
      name: appConfig.name,
      version: appConfig.version,
      environment: appConfig.environment,
      port: appConfig.port,
      eventType: 'application_startup',
    });

    // Initialize the application (database, services, etc.)
    const server = await initializeApplication(config);

    // Log successful startup
    contextLogger.info('Application started successfully', {
      port: appConfig.port,
      environment: appConfig.environment,
      eventType: 'application_ready',
    });

    // Setup graceful shutdown handlers
    const gracefulShutdown = async (signal: string) => {
      contextLogger.info(`${signal} received, shutting down gracefully`, {
        signal,
        eventType: 'application_shutdown_start',
      });

      try {
        await shutdownApplication(server);
        contextLogger.info('Application shutdown completed', {
          eventType: 'application_shutdown_complete',
        });
        process.exit(0);
      } catch (error) {
        contextLogger.error('Error during shutdown', {
          error: (error as Error).message,
          stack: (error as Error).stack,
          eventType: 'application_shutdown_error',
        });
        process.exit(1);
      }
    };

    // Handle graceful shutdown signals
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  } catch (error) {
    contextLogger.error('Failed to start application', {
      error: (error as Error).message,
      stack: (error as Error).stack,
      eventType: 'application_startup_error',
    });
    process.exit(1);
  }
}

// Handle uncaught exceptions
process.on('uncaughtException', error => {
  contextLogger.error('Uncaught exception - shutting down', {
    error: error.message,
    stack: error.stack,
    eventType: 'system_error',
  });
  process.exit(1);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  contextLogger.error('Unhandled promise rejection - shutting down', {
    reason: String(reason),
    promise: String(promise),
    eventType: 'system_error',
  });
  process.exit(1);
});

// Start the application
main().catch(error => {
  console.error('Fatal error during application startup:', error);
  process.exit(1);
});

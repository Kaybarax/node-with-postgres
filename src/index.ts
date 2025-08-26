/**
 * Main application entry point
 */

import { startServer } from './app';
import { contextLogger } from './utils/logger';

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  contextLogger.error('Uncaught exception - shutting down', {
    error: error.message,
    stack: error.stack,
    eventType: 'system_error'
  });
  process.exit(1);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  contextLogger.error('Unhandled promise rejection - shutting down', {
    reason: String(reason),
    promise: String(promise),
    eventType: 'system_error'
  });
  process.exit(1);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  contextLogger.info('SIGTERM received, shutting down gracefully', {
    eventType: 'system_shutdown'
  });
  process.exit(0);
});

process.on('SIGINT', () => {
  contextLogger.info('SIGINT received, shutting down gracefully', {
    eventType: 'system_shutdown'
  });
  process.exit(0);
});

// Start the server
const port = parseInt(process.env.PORT || '3000', 10);
startServer(port);
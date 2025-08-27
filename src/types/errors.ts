/**
 * Custom error classes for the payment webhook system
 */

/**
 * Base error class for all application errors
 */
export abstract class AppError extends Error {
  abstract readonly statusCode: number;
  abstract readonly code: string;
  readonly isOperational: boolean = true;

  constructor(
    message: string,
    public readonly details?: object,
  ) {
    super(message);
    this.name = this.constructor.name;
    Error.captureStackTrace(this, this.constructor);
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.details,
      },
      timestamp: new Date().toISOString(),
    };
  }
}

/**
 * Validation error for invalid request data (400 Bad Request)
 */
export class ValidationError extends AppError {
  readonly statusCode = 400;
  readonly code = 'VALIDATION_ERROR';

  constructor(message: string, details?: object) {
    super(message, details);
  }
}

/**
 * Not found error for non-existent resources (404 Not Found)
 */
export class NotFoundError extends AppError {
  readonly statusCode = 404;
  readonly code = 'NOT_FOUND';

  constructor(message: string, details?: object) {
    super(message, details);
  }
}

/**
 * Conflict error for duplicate resources or constraint violations (409 Conflict)
 */
export class ConflictError extends AppError {
  readonly statusCode = 409;
  readonly code = 'CONFLICT';

  constructor(message: string, details?: object) {
    super(message, details);
  }
}

/**
 * Database error for database-related issues (500 Internal Server Error)
 */
export class DatabaseError extends AppError {
  readonly statusCode = 500;
  readonly code = 'DATABASE_ERROR';

  constructor(message: string, details?: object) {
    super(message, details);
  }
}

/**
 * Processing error for event processing failures (500 Internal Server Error)
 */
export class ProcessingError extends AppError {
  readonly statusCode = 500;
  readonly code = 'PROCESSING_ERROR';

  constructor(message: string, details?: object) {
    super(message, details);
  }
}

/**
 * Configuration error for system configuration issues (500 Internal Server Error)
 */
export class ConfigurationError extends AppError {
  readonly statusCode = 500;
  readonly code = 'CONFIGURATION_ERROR';

  constructor(message: string, details?: object) {
    super(message, details);
  }
}

/**
 * Request validation middleware using Zod schemas
 */

import { Request, Response, NextFunction } from 'express';
import { ZodSchema, ZodError } from 'zod';
import { PaymentWebhookRequestSchema } from '../types/validation';

/**
 * Generic validation middleware factory
 */
export function validateRequest<T>(schema: ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      // Validate request body against schema
      const validatedData = schema.parse(req.body);
      
      // Attach validated data to request object
      req.body = validatedData;
      
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        // Format validation errors
        const validationErrors = error.issues.map((err: any) => ({
          field: err.path.join('.'),
          message: err.message,
          code: err.code
        }));

        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: validationErrors
          },
          timestamp: new Date().toISOString(),
          request_id: req.headers['x-request-id'] || 'unknown'
        });
        return;
      }

      // Handle unexpected errors
      res.status(500).json({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred during validation'
        },
        timestamp: new Date().toISOString(),
        request_id: req.headers['x-request-id'] || 'unknown'
      });
    }
  };
}

/**
 * Specific validation middleware for payment webhook requests
 */
export const validatePaymentWebhook = validateRequest(PaymentWebhookRequestSchema);

/**
 * Middleware to validate JSON parsing
 */
export function validateJSON(req: Request, res: Response, next: NextFunction): void {
  // Check if request has JSON content type
  if (req.headers['content-type'] !== 'application/json') {
    res.status(400).json({
      error: {
        code: 'INVALID_CONTENT_TYPE',
        message: 'Content-Type must be application/json'
      },
      timestamp: new Date().toISOString(),
      request_id: req.headers['x-request-id'] || 'unknown'
    });
    return;
  }

  // Check if body exists and is an object
  if (!req.body || typeof req.body !== 'object') {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Request body must be valid JSON'
      },
      timestamp: new Date().toISOString(),
      request_id: req.headers['x-request-id'] || 'unknown'
    });
    return;
  }

  next();
}
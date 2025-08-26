/**
 * Request ID middleware for tracking requests
 */

import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';

/**
 * Middleware to add request ID to all requests
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Use existing request ID from header or generate a new one
  const requestId = req.headers['x-request-id'] as string || randomUUID();
  
  // Set the request ID in the request headers
  req.headers['x-request-id'] = requestId;
  
  // Also set it in the response headers for client tracking
  res.setHeader('x-request-id', requestId);
  
  next();
}
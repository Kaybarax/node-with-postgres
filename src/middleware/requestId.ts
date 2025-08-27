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
  const existing = req.headers['x-request-id'] as string | undefined;
  let requestId: string;
  if (existing) {
    requestId = existing;
  } else {
    requestId = randomUUID();
    // Flag that this was system-generated so error responses can prefer 'unknown'
    (req as any)._generatedRequestId = true;
    req.headers['x-request-id'] = requestId;
  }

  // For successful / normal flows we still expose the ID (even if generated)
  res.setHeader('x-request-id', requestId);
  
  next();
}
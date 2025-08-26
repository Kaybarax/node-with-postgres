/**
 * Unit tests for error classes
 */

import {
  ValidationError,
  NotFoundError,
  ConflictError,
  DatabaseError,
  ProcessingError,
  ConfigurationError
} from '../errors';

describe('Error Classes', () => {
  describe('ValidationError', () => {
    it('should create a validation error with correct properties', () => {
      const error = new ValidationError('Invalid input', { field: 'amount_cents' });
      
      expect(error.statusCode).toBe(400);
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.message).toBe('Invalid input');
      expect(error.details).toEqual({ field: 'amount_cents' });
      expect(error.isOperational).toBe(true);
    });

    it('should serialize to JSON correctly', () => {
      const error = new ValidationError('Invalid input');
      const json = error.toJSON();
      
      expect(json.error.code).toBe('VALIDATION_ERROR');
      expect(json.error.message).toBe('Invalid input');
      expect(json.timestamp).toBeDefined();
    });
  });

  describe('NotFoundError', () => {
    it('should create a not found error with correct properties', () => {
      const error = new NotFoundError('Invoice not found', { invoice_id: '123' });
      
      expect(error.statusCode).toBe(404);
      expect(error.code).toBe('NOT_FOUND');
      expect(error.message).toBe('Invoice not found');
      expect(error.details).toEqual({ invoice_id: '123' });
    });
  });

  describe('ConflictError', () => {
    it('should create a conflict error with correct properties', () => {
      const error = new ConflictError('Duplicate event ID', { event_id: 'evt_123' });
      
      expect(error.statusCode).toBe(409);
      expect(error.code).toBe('CONFLICT');
      expect(error.message).toBe('Duplicate event ID');
      expect(error.details).toEqual({ event_id: 'evt_123' });
    });
  });

  describe('DatabaseError', () => {
    it('should create a database error with correct properties', () => {
      const error = new DatabaseError('Connection failed');
      
      expect(error.statusCode).toBe(500);
      expect(error.code).toBe('DATABASE_ERROR');
      expect(error.message).toBe('Connection failed');
    });
  });

  describe('ProcessingError', () => {
    it('should create a processing error with correct properties', () => {
      const error = new ProcessingError('Event processing failed');
      
      expect(error.statusCode).toBe(500);
      expect(error.code).toBe('PROCESSING_ERROR');
      expect(error.message).toBe('Event processing failed');
    });
  });

  describe('ConfigurationError', () => {
    it('should create a configuration error with correct properties', () => {
      const error = new ConfigurationError('Missing environment variable');
      
      expect(error.statusCode).toBe(500);
      expect(error.code).toBe('CONFIGURATION_ERROR');
      expect(error.message).toBe('Missing environment variable');
    });
  });
});
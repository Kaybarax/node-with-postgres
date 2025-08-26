# Integration Test Suite

This directory contains comprehensive integration tests for the payment webhook system, covering all requirements specified in the design document.

## Test Files

### 1. webhook-flow.test.ts
**Requirements Covered:** 1.1, 1.2, 1.3, 1.4, 2.1, 2.2, 2.3, 2.4, 2.5

**Test Categories:**
- **Complete Webhook Processing Flow**
  - End-to-end webhook processing
  - Payment event recording and invoice status updates
  
- **Idempotency Behavior**
  - Duplicate event handling
  - Database unique constraint enforcement
  
- **Status Transition Scenarios**
  - Status remains "sent" when no payments
  - Status becomes "partially_paid" for partial payments
  - Status becomes "paid" for full/over payments
  - Multiple payment handling
  - Refund processing
  
- **Transaction Integrity**
  - Atomic operations within database transactions

### 2. async-processing.test.ts
**Requirements Covered:** 4.1, 4.2, 4.3, 4.4, 4.5

**Test Categories:**
- **Event Queue Processing**
  - Single worker event processing
  - Multiple worker concurrent processing
  - Database-level locking for concurrent access
  
- **Retry Logic and Failure Handling**
  - Exponential backoff retry mechanism
  - Permanent failure after max attempts
  - Database error handling during processing
  - Retry delay calculation verification
  
- **Concurrent Processing Scenarios**
  - High-volume event processing
  - Worker statistics monitoring
  - Graceful worker shutdown

### 3. error-handling.test.ts
**Requirements Covered:** 3.1, 3.2, 3.3, 3.4

**Test Categories:**
- **Validation Error Scenarios**
  - Invalid event type validation
  - Non-positive amount validation
  - Missing required fields validation
  - Malformed JSON handling
  - Invalid content type handling
  - Invalid UUID format validation
  - Empty/whitespace event_id validation
  - Multiple validation errors
  
- **Not Found Error Scenarios**
  - Non-existent invoice_id handling
  - Unknown route handling
  - Wrong HTTP method handling
  
- **Database Error Scenarios**
  - Database connection error handling
  - Database constraint violation handling
  - Transaction rollback scenarios
  - Database timeout scenarios
  
- **Network Failure Scenarios**
  - Large request payload handling
  - Missing request ID header handling
  - Concurrent request handling
  - Malformed header handling
  - Empty/null request body handling
  
- **Error Response Format Consistency**
  - Consistent error response structure
  - Request ID inclusion in error responses
  - Missing request ID graceful handling

## Test Features

### Database Setup
- Automatic test database initialization
- Clean state between tests
- Transaction rollback for isolation
- Test fixture creation utilities

### Mocking and Stubbing
- Event processor mocking for failure scenarios
- Database connection simulation
- Worker behavior simulation

### Concurrency Testing
- Multiple worker simulation
- Database locking verification
- Race condition testing

### Performance Testing
- High-volume event processing
- Concurrent request handling
- Worker statistics monitoring

## Running the Tests

```bash
# Run all integration tests
npm test -- --testPathPatterns="integration"

# Run specific test file
npm test -- src/__tests__/integration/webhook-flow.test.ts

# Run with coverage
npm test -- --coverage --testPathPatterns="integration"
```

## Prerequisites

- PostgreSQL test database running
- Environment variables configured for test database
- All dependencies installed

## Test Database Configuration

The tests use a separate test database configured via environment variables:
- `TEST_DB_HOST` (default: localhost)
- `TEST_DB_PORT` (default: 5432)
- `TEST_DB_NAME` (default: payment_webhook_system_test)
- `TEST_DB_USER` (default: postgres)
- `TEST_DB_PASSWORD` (default: postgres)

## Coverage

The integration tests provide comprehensive coverage of:
- All webhook endpoint scenarios
- All validation error cases
- All database error conditions
- All async processing scenarios
- All retry and failure mechanisms
- All status transition logic
- All idempotency requirements
- All transaction integrity requirements
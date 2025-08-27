# Database Setup and Management

This directory contains the database schema, migrations, and connection management for the payment webhook system.

## Prerequisites

- PostgreSQL 12+ installed and running
- Node.js and npm installed
- Environment variables configured (see `.env.example`)

## Quick Start

1. **Set up environment variables:**

   ```bash
   cp .env.example .env
   # Edit .env with your database credentials
   ```

2. **Create databases:**

   ```sql
   -- Connect to PostgreSQL as superuser
   CREATE DATABASE payment_webhook_system;
   CREATE DATABASE payment_webhook_system_test;
   ```

3. **Run migrations:**
   ```bash
   npm run migrate
   ```

## Database Schema

### Tables

#### `invoices`

- Stores invoice information with amount and status
- Status transitions: `sent` → `partially_paid` → `paid`
- Primary key: UUID

#### `payment_events`

- Records all payment events received via webhooks
- Enforces idempotency via unique `event_id`
- Foreign key reference to `invoices`

#### `event_queue`

- Manages asynchronous event processing
- Supports retry logic with exponential backoff
- JSONB payload for flexible event data

#### `schema_migrations`

- Tracks executed migrations
- Automatically created by migration system

## Usage

### Initialize Database Connection

```typescript
import { initializeDatabase, closeDatabase } from './database';

// Initialize connection pool and run migrations
await initializeDatabase();

// Close connection when shutting down
await closeDatabase();
```

### Execute Queries

```typescript
import { db } from './database';

// Simple query
const result = await db.query('SELECT * FROM invoices WHERE id = $1', [invoiceId]);

// Transaction
await db.transaction(async client => {
  await client.query('INSERT INTO invoices ...');
  await client.query('INSERT INTO payment_events ...');
});
```

### Health Checks

```typescript
import { checkDatabaseHealth } from './database';

const health = await checkDatabaseHealth();
console.log(health.status); // 'healthy' or 'unhealthy'
```

## Migration Management

### Running Migrations

```bash
# Run all pending migrations
npm run migrate

# Set up database (initialize + migrate)
npm run db:setup
```

### Creating New Migrations

1. Create a new SQL file in `src/database/migrations/`
2. Use sequential numbering: `004_description.sql`
3. Include both `CREATE` statements and indexes
4. Test with both development and test databases

### Migration File Format

```sql
-- Migration: Brief description
-- Description: Detailed explanation of changes

CREATE TABLE IF NOT EXISTS table_name (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- columns...
);

-- Create indexes
CREATE INDEX IF NOT EXISTS idx_table_column ON table_name(column);
```

## Testing

### Test Database Setup

There are two main ways to run tests that hit PostgreSQL.

#### 1. Local Dockerized Test Postgres (Recommended)

Uses container `postgres-test` on host port 5433.

```bash
npm run test:local               # Full suite
npm run test:local -- src/database/__tests__/connection.test.ts
```

This script:

1. Starts (or reuses) the `postgres-test` service
2. Waits for readiness
3. Exports `TEST_DB_*` env vars
4. Runs Jest

#### 2. Your Own Local Postgres (Default 5432)

If you have a local Postgres already:

```bash
createdb payment_webhook_system_test   # or CREATE DATABASE inside psql
npm test -- src/database/__tests__/connection.test.ts
```

Ensure credentials match defaults (`postgres/postgres`). Otherwise export:

```bash
export TEST_DB_HOST=localhost
export TEST_DB_PORT=5432
export TEST_DB_NAME=payment_webhook_system_test
export TEST_DB_USER=postgres
export TEST_DB_PASSWORD=postgres
npm test
```

#### Running Only Structure Tests (No DB Needed)

```bash
npm test -- src/database/__tests__/structure.test.ts
```

#### Selective Test Execution

```bash
# Only migration tests
npm run test:local -- src/database/__tests__/migrator.test.ts

# Pattern match
npm run test:local -- -t "Migration"
```

#### Frequent Issues

| Error                                     | Cause                                         | Resolution                                                    |
| ----------------------------------------- | --------------------------------------------- | ------------------------------------------------------------- |
| `Database connection failed:`             | No reachable Postgres at configured host/port | Use `npm run test:local` or set `TEST_DB_PORT` correctly      |
| Permission denied on CREATE DATABASE      | Connecting without superuser rights           | Create DB manually with a superuser or skip auto-create logic |
| Duplicate key / constraint violation logs | Intentional during negative test cases        | Safe to ignore if test passes                                 |

### Test Utilities

```typescript
import { setupTestDatabase, teardownTestDatabase, createTestFixtures } from './database';

// In test setup
beforeAll(async () => {
  await setupTestDatabase();
});

afterAll(async () => {
  await teardownTestDatabase();
});

// Create test data
const { invoiceId, eventId } = await createTestFixtures();
```

## Configuration

### Environment Variables

| Variable                | Description             | Default                  |
| ----------------------- | ----------------------- | ------------------------ |
| `DB_HOST`               | Database host           | `localhost`              |
| `DB_PORT`               | Database port           | `5432`                   |
| `DB_NAME`               | Database name           | `payment_webhook_system` |
| `DB_USER`               | Database user           | `postgres`               |
| `DB_PASSWORD`           | Database password       | `postgres`               |
| `DB_SSL`                | Enable SSL              | `false`                  |
| `DB_MAX_CONNECTIONS`    | Max pool connections    | `20`                     |
| `DB_IDLE_TIMEOUT`       | Idle timeout (ms)       | `30000`                  |
| `DB_CONNECTION_TIMEOUT` | Connection timeout (ms) | `2000`                   |

### Test Database Variables

Use `TEST_DB_*` prefix for test database configuration.

## Monitoring

### Connection Pool Stats

```typescript
import { db } from './database';

const stats = db.getPoolStats();
console.log({
  total: stats.totalCount,
  idle: stats.idleCount,
  waiting: stats.waitingCount,
});
```

### Logging

All database operations are logged with structured JSON format:

- Query execution times
- Transaction boundaries
- Connection pool events
- Error details with stack traces

## Troubleshooting

### Common Issues

1. **Connection refused**: Check PostgreSQL is running and credentials are correct
2. **Migration failures**: Ensure database exists and user has proper permissions
3. **Test failures**: Verify test database is accessible and clean

### Debug Logging

Set `LOG_LEVEL=debug` to see detailed query logs and timing information.

### Performance

- Monitor connection pool usage
- Add indexes for frequently queried columns
- Use transactions for related operations
- Consider read replicas for high-read workloads

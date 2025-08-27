# Payment Webhook System

A scalable TypeScript Node.js application for processing payment events and updating invoice statuses in real-time. Features asynchronous event processing, comprehensive monitoring, and containerized deployment.

## Features

- 🚀 **Asynchronous Event Processing** - Queue-based event handling with retry logic
- 🔒 **Idempotency Controls** - Prevents duplicate payment processing
- 📊 **Comprehensive Monitoring** - Health checks, metrics, and structured logging
- 🐳 **Docker Support** - Full containerization with development and production configurations
- 🧪 **Test Coverage** - Unit and integration tests with Jest
- ⚙️ **Environment Configuration** - Flexible configuration management for different environments

## Project Structure

```
src/
├── config/          # Configuration management
├── controllers/     # HTTP request handlers
├── services/        # Business logic layer
├── repositories/    # Data access layer
├── processors/      # Event processing logic
├── workers/         # Background job workers
├── middleware/      # Express middleware
├── monitoring/      # Health checks and metrics
├── database/        # Database connection and migrations
├── types/           # TypeScript type definitions
├── utils/           # Utility functions
└── __tests__/       # Test files
```

## Quick Start

### Using Docker (Recommended)

1. **Development environment (auto-migrations & readiness healthcheck):**

   ```bash
   npm run docker:dev
   ```

   On startup the container will:
   - Run pending migrations (including pgcrypto extension enablement)
   - Start the app after DB is ready
   - Expose readiness at `/health/ready` used by the compose healthcheck

2. **Production environment:**

   ```bash
   npm run docker:prod
   ```

3. **Full stack + automatic readiness + smoke checks (tester friendly):**

   ```bash
   npm run docker:smoke
   ```

   This will:
   - Build images & start the stack detached
   - Wait until `/health/ready` returns ready (timeout 120s)
   - Run a smoke script hitting liveness, readiness, metrics, and posting a sample webhook

### Local Development

1. **Install dependencies:**

   ```bash
   npm install
   ```

2. **Set up environment:**

   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

3. **Start PostgreSQL:**

   ```bash
   docker run -d --name postgres-dev \
     -e POSTGRES_DB=payment_webhook_system \
     -e POSTGRES_USER=postgres \
     -e POSTGRES_PASSWORD=postgres \
     -p 5432:5432 postgres:15-alpine
   ```

4. **Run migrations and start:**

   ```bash
   npm run migrate
   npm run dev
   ```

## API Endpoints

### Webhook Endpoints

- `POST /webhooks/payments` - Process payment events

### Health & Monitoring

- `GET /health` - Overall health status
- `GET /health/live` - Liveness probe
- `GET /health/ready` - Readiness probe
- `GET /metrics` - Application metrics

## Configuration

The application uses environment variables for configuration. See `.env.example` for all available options.

### Key Configuration Sections

- **Application**: Port, environment, logging
- **Database**: Connection settings, pool configuration
- **Webhook**: Security settings, retry configuration
- **Event Processing**: Worker settings, batch sizes

## Available Scripts

### Development

- `npm run dev` - Run in development mode with hot reloading
- `npm run build` - Compile TypeScript to JavaScript
- `npm start` - Run the compiled application

### Testing

- `npm test` - Run all tests
- `npm run test:watch` - Run tests in watch mode
- `npm run test:coverage` - Run tests with coverage report

### Database

- `npm run migrate` - Run database migrations
- `npm run db:setup` - Initialize database
- `npm run db:test-setup` - Set up test database

### Docker

- `npm run docker:dev` - Start development environment
- `npm run docker:prod` - Start production environment
- `npm run docker:test` - Run tests in Docker
- `npm run docker:clean` - Clean up Docker resources
- `npm run docker:up` - Compose up (detached) with build
- `npm run wait:ready` - Wait for readiness endpoint (parametrized)
- `npm run smoke` - Run local smoke checks (assumes service already running)
- `npm run docker:smoke` - One command build + up + readiness wait + smoke

### Makefile (Convenience)

If you prefer GNU Make shortcuts:

```bash
make dev        # start dev compose (auto-migrate + readiness)
make migrate    # run migrations in dev container
make smoke      # docker smoke test
make clean      # remove containers & volumes
make rebuild    # clean then start dev
make prod       # run production compose
```

Or via npm pass-through aliases (works inside some IDE task runners that only expose npm scripts):

```bash
npm run make:dev
npm run make:smoke
```

### Verification / Smoke Testing

After starting the stack you can manually verify:

```bash
curl -s http://localhost:3000/health/live
curl -s http://localhost:3000/health/ready
curl -s http://localhost:3000/metrics | jq '.'
```

Or just rely on `npm run docker:smoke` which automates these plus a sample webhook POST.

### Orphan Containers / Port Conflicts

If you previously ran `npm run docker:run` (standalone container) you may see a warning about orphan containers or encounter a 3000 port bind error. Clean up with:

```bash
docker stop payment-webhook-app 2>/dev/null || true
docker rm payment-webhook-app 2>/dev/null || true
docker-compose -f docker-compose.dev.yml up --build --remove-orphans
```

### Automatic UUID Generation

Migrations include enabling `pgcrypto` (migration `000_enable_pgcrypto.sql`) so `gen_random_uuid()` works for UUID primary keys without manual extension setup.

## Deployment

For detailed deployment instructions, see [DEPLOYMENT.md](./DEPLOYMENT.md).

### Quick Deployment

1. **Using deployment script:**

   ```bash
   ./scripts/deploy.sh production
   ```

2. **Using Docker Compose:**

   ```bash
   docker-compose up -d
   ```

## Architecture

The system follows a layered architecture with clear separation of concerns:

1. **API Layer** - Express.js controllers handle HTTP requests
2. **Service Layer** - Business logic and orchestration
3. **Repository Layer** - Data access abstraction
4. **Event Processing** - Asynchronous event handling with workers
5. **Monitoring** - Health checks, metrics, and logging

### Event Types & Queue Processing

Incoming HTTP webhook requests are enqueued as a generic `payment_webhook` event type. The background worker uses `PaymentEventProcessor` to unwrap the payload and act on the concrete payment event designated by `payload.type` (`payment_received` or `payment_refunded`). This indirection lets the ingestion layer stay stable while adding new concrete payment event types in the future without changing the external webhook endpoint or queueing logic.

### Deferred Worker Startup

The event worker waits for the `schema_migrations` table to exist before starting. If not present at boot (e.g., first run while migrations execute) it retries for up to ~60 seconds, avoiding noisy missing-table errors.

## Dependencies

### Core Dependencies

- **Express.js** - Web framework
- **PostgreSQL** - Database with pg client
- **Zod** - Runtime type validation
- **Winston** - Structured logging

### Development Dependencies

- **TypeScript** - Type safety and compilation
- **Jest** - Testing framework with supertest
- **ESLint** - Code linting
- **ts-node** - Development runtime

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes with tests
4. Run the test suite
5. Submit a pull request

## License

MIT License - see LICENSE file for details

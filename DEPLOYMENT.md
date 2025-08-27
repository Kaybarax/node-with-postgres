# Deployment Guide

This document provides comprehensive instructions for deploying the Payment Webhook System in different environments.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Environment Configuration](#environment-configuration)
- [Local Development](#local-development)
- [Docker Deployment](#docker-deployment)
- [Production Deployment](#production-deployment)
- [Monitoring and Health Checks](#monitoring-and-health-checks)
- [Troubleshooting](#troubleshooting)

## Prerequisites

- Node.js 18+ (for local development)
- Docker and Docker Compose
- PostgreSQL 15+ (if not using Docker)
- Git

## Environment Configuration

The application uses environment variables for configuration. Create appropriate `.env` files for each environment:

### Required Environment Variables

```bash
# Application Configuration
NODE_ENV=production|staging|development|test
APP_NAME=payment-webhook-system
APP_VERSION=1.0.0
PORT=3000

# Database Configuration
DB_HOST=localhost
DB_PORT=5432
DB_NAME=payment_webhook_system
DB_USER=postgres
DB_PASSWORD=your-password
DB_SSL=false|true
DB_MAX_CONNECTIONS=20
DB_IDLE_TIMEOUT=30000
DB_CONNECTION_TIMEOUT=2000

# Test Database (only for test environment)
TEST_DB_HOST=localhost
TEST_DB_PORT=5432
TEST_DB_NAME=payment_webhook_system_test
TEST_DB_USER=postgres
TEST_DB_PASSWORD=postgres

# Logging Configuration
LOG_LEVEL=error|warn|info|debug
LOG_FORMAT=json|simple

# Webhook Configuration
WEBHOOK_SECRET=your-webhook-secret
WEBHOOK_MAX_RETRIES=3
WEBHOOK_RETRY_DELAY_MS=1000

# Event Processing Configuration
EVENT_MAX_CONCURRENT_WORKERS=5
EVENT_POLL_INTERVAL_MS=1000
EVENT_BATCH_SIZE=10
```

### Environment Files

- `.env.example` - Template with all available options
- `.env.production` - Production configuration
- `.env.staging` - Staging configuration
- `.env` - Local development (create from .env.example)

## Local Development

### Option 1: Native Development

1. **Install dependencies:**

   ```bash
   npm install
   ```

2. **Set up environment:**

   ```bash
   cp .env.example .env
   # Edit .env with your local configuration
   ```

3. **Start PostgreSQL:**

   ```bash
   # Using Docker
   docker run -d \
     --name postgres-dev \
     -e POSTGRES_DB=payment_webhook_system \
     -e POSTGRES_USER=postgres \
     -e POSTGRES_PASSWORD=postgres \
     -p 5432:5432 \
     postgres:15-alpine
   ```

4. **Run database migrations:**

   ```bash
   npm run migrate
   ```

5. **Start the application:**
   ```bash
   npm run dev
   ```

### Option 2: Docker Development

1. **Start development environment:**

   ```bash
   npm run docker:dev
   ```

   This will start:
   - PostgreSQL database
   - Test database
   - Application with hot reloading
   - Debug port (9229) for debugging

2. **Run tests:**
   ```bash
   npm run docker:test
   ```

## Docker Deployment

### Production Docker Deployment

1. **Using Docker Compose (Recommended):**

   ```bash
   # Start all services
   npm run docker:prod

   # Or manually
   docker-compose up -d
   ```

2. **Using deployment script:**

   ```bash
   ./scripts/deploy.sh production
   ```

3. **Manual Docker deployment:**

   ```bash
   # Build image
   docker build -t payment-webhook-system .

   # Run container
   docker run -d \
     --name payment-webhook-app \
     --env-file .env.production \
     -p 3000:3000 \
     payment-webhook-system
   ```

### Available Docker Commands

```bash
# Build and run production
npm run docker:prod

# Build and run development
npm run docker:dev

# Run tests in Docker
npm run docker:test

# Clean up Docker resources
npm run docker:clean

# Build Docker image only
npm run docker:build

# Bring up stack detached (build + start)
npm run docker:up

# Wait for readiness endpoint (used internally by docker:smoke)
npm run wait:ready

# Run smoke checks against a running stack
npm run smoke

# Full end-to-end (build, up, wait, smoke) – ideal for CI or reviewers
npm run docker:smoke
```

## Production Deployment

### Prerequisites

1. **Server Requirements:**
   - Linux server (Ubuntu 20.04+ recommended)
   - Docker and Docker Compose installed
   - PostgreSQL database (can be external)
   - Reverse proxy (Nginx recommended)
   - SSL certificate

2. **Database Setup:**
   ```sql
   CREATE DATABASE payment_webhook_system;
   CREATE USER webhook_user WITH PASSWORD 'secure_password';
   GRANT ALL PRIVILEGES ON DATABASE payment_webhook_system TO webhook_user;
   ```

### Deployment Steps

1. **Clone repository:**

   ```bash
   git clone <repository-url>
   cd payment-webhook-system
   ```

2. **Configure environment:**

   ```bash
   cp .env.production .env
   # Edit .env with production values
   ```

3. **Deploy using script:**

   ```bash
   ./scripts/deploy.sh production
   ```

4. **Set up reverse proxy (Nginx example):**

   ```nginx
   server {
       listen 80;
       server_name your-domain.com;

       location / {
           proxy_pass http://localhost:3000;
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }

       location /health {
           proxy_pass http://localhost:3000/health;
           access_log off;
       }
   }
   ```

### Environment-Specific Configurations

#### Production

- `NODE_ENV=production`
- SSL enabled for database
- JSON logging
- Higher connection limits
- Webhook secrets from secure storage

#### Staging

- `NODE_ENV=staging`
- Debug logging enabled
- Separate database
- Test webhook endpoints

#### Development

- `NODE_ENV=development`
- Simple logging format
- Hot reloading enabled
- Debug ports exposed

## Monitoring and Health Checks

### Health Check Endpoints

- `GET /health` - Overall health status
- `GET /health/live` - Liveness probe (for Kubernetes)
- `GET /health/ready` - Readiness probe (for Kubernetes)

### Metrics Endpoints

- `GET /metrics` - Application metrics
- `POST /metrics/reset` - Reset metrics counters

### Docker Health Checks

The Docker containers include built-in health checks. For a quick end‑to‑end validation use:

```bash
npm run docker:smoke
```

This command waits for readiness then exercises key endpoints. Under the hood it calls the script `scripts/wait-for-ready.sh` (polls `/health/ready`) and `scripts/smoke.sh` (hits liveness, readiness, metrics, and posts a sample webhook event).

```bash
# Check container health
docker ps

# View health check logs
docker inspect payment-webhook-app | grep Health -A 10
```

### Logging

Logs are structured JSON in production:

```bash
# View application logs
docker logs payment-webhook-app

# Follow logs
docker logs -f payment-webhook-app

# View specific log levels
docker logs payment-webhook-app 2>&1 | grep '"level":"error"'
```

## Troubleshooting

### Common Issues

1. **Database Connection Failed:**

   ```bash
   # Check database connectivity
   docker exec -it postgres-container psql -U postgres -d payment_webhook_system -c "SELECT 1;"

   # Check environment variables
   docker exec payment-webhook-app env | grep DB_
   ```

2. **Application Won't Start:**

   ```bash
   # Check application logs
   docker logs payment-webhook-app

   # Check configuration
   docker exec payment-webhook-app node -e "console.log(require('./dist/config').config)"
   ```

3. **Health Check Failing:**

   ```bash
   # Test health endpoint manually
   curl http://localhost:3000/health

   # Check database health
   curl http://localhost:3000/health/ready
   ```

### Performance Tuning

1. **Database Connection Pool:**
   - Adjust `DB_MAX_CONNECTIONS` based on load
   - Monitor connection usage via `/metrics`

2. **Event Processing:**
   - Tune `EVENT_MAX_CONCURRENT_WORKERS` for throughput
   - Adjust `EVENT_POLL_INTERVAL_MS` for latency vs. CPU usage

3. **Memory Usage:**
   - Monitor container memory usage
   - Adjust Node.js heap size if needed: `--max-old-space-size=2048`

### Backup and Recovery

1. **Database Backup:**

   ```bash
   docker exec postgres-container pg_dump -U postgres payment_webhook_system > backup.sql
   ```

2. **Database Restore:**
   ```bash
   docker exec -i postgres-container psql -U postgres payment_webhook_system < backup.sql
   ```

### Security Considerations

1. **Environment Variables:**
   - Never commit `.env` files with secrets
   - Use Docker secrets or external secret management
   - Rotate webhook secrets regularly

2. **Network Security:**
   - Use HTTPS in production
   - Implement rate limiting
   - Validate webhook signatures

3. **Container Security:**
   - Run as non-root user (already configured)
   - Keep base images updated
   - Scan for vulnerabilities regularly

## Support

For issues and questions:

1. Check application logs
2. Verify configuration
3. Test health endpoints
4. Review this deployment guide

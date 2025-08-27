#!/usr/bin/env bash
set -euo pipefail

# Start (or ensure) postgres-test container is running on host port 5433
if ! docker compose -f docker-compose.dev.yml ps --status running --services | grep -q '^postgres-test$'; then
  echo "[test-local] Starting postgres-test container..." >&2
  docker compose -f docker-compose.dev.yml up -d postgres-test
fi

# Wait for readiness
echo "[test-local] Waiting for postgres-test to become ready..." >&2
for i in {1..30}; do
  if docker exec payment-webhook-postgres-test-dev pg_isready -U postgres >/dev/null 2>&1; then
    echo "[test-local] Postgres is ready" >&2
    break
  fi
  sleep 1
  if [[ $i -eq 30 ]]; then
    echo "[test-local] Postgres did not become ready in time" >&2
    exit 1
  fi
done

export NODE_ENV=test
export TEST_DB_HOST=localhost
export TEST_DB_PORT=5433
export TEST_DB_NAME=payment_webhook_system_test
export TEST_DB_USER=postgres
export TEST_DB_PASSWORD=postgres

# Optional quieter logs
export LOG_LEVEL=error

echo "[test-local] Running Jest tests with test DB on localhost:5433" >&2
exec npm test -- "$@"

#!/usr/bin/env bash
set -euo pipefail
base=${BASE_URL:-http://localhost:3000}
fail=0

function check() {
  name="$1"; path="$2"; method="${3:-GET}"; data="${4:-}";
  if [ "$method" = POST ]; then
    resp=$(curl -fsS -H 'Content-Type: application/json' -d "$data" "$base$path" 2>/dev/null || true)
  else
    resp=$(curl -fsS "$base$path" 2>/dev/null || true)
  fi
  if [ -z "$resp" ]; then
    echo "[FAIL] $name ($path)"; fail=1; return
  fi
  echo "[OK] $name: $resp" | sed 's/\n/ /g'
}

echo "Running smoke checks against $base"
check "Liveness" /health/live
check "Readiness" /health/ready
check "Metrics" /metrics
# Post a dummy webhook event
payload='{"id":"smoke-1","type":"payment_received","amount":1000,"currency":"USD","invoice_id":"inv_smoke","timestamp":"'"$(date -Is)"'"}'
check "Webhook" /webhooks/payments POST "$payload"

if [ $fail -eq 0 ]; then
  echo "Smoke tests passed"; exit 0
else
  echo "Smoke tests failed"; exit 1
fi

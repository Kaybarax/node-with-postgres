#!/usr/bin/env bash
set -euo pipefail
URL="${1:-http://localhost:3000/health/ready}"
TIMEOUT="${2:-120}"
SLEEP=2
END=$((SECONDS+TIMEOUT))
printf "Waiting for readiness: %s (timeout %ss)\n" "$URL" "$TIMEOUT"
while [ $SECONDS -lt $END ]; do
  if OUT=$(curl -fsS "$URL" 2>/dev/null); then
    echo "Service ready:" "$OUT"
    exit 0
  fi
  printf '.'
  sleep $SLEEP
done
echo "\nTimeout waiting for $URL" >&2
exit 1

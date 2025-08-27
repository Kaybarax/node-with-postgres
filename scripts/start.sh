#!/bin/bash

# Startup script for payment webhook system
set -e

ENVIRONMENT=${1:-development}
ENV_FILE=".env"

# Use environment-specific file if it exists
if [[ -f ".env.$ENVIRONMENT" ]]; then
    ENV_FILE=".env.$ENVIRONMENT"
    echo "Using environment file: $ENV_FILE"
fi

# Load environment variables but don't overwrite ones already set (e.g. from docker-compose)
if [[ -f "$ENV_FILE" ]]; then
    echo "Loading variables from $ENV_FILE (without overriding existing exports)"
    while IFS='=' read -r key value; do
        # Skip comments and empty lines
        if [[ -z "$key" || "$key" =~ ^# ]]; then
            continue
        fi
        # Trim possible carriage return
        value="${value%$'\r'}"
        # Only export if not already defined
        if [[ -z "${!key}" ]]; then
            export "$key"="$value"
        fi
    done < "$ENV_FILE"
else
    echo "Warning: No environment file found at $ENV_FILE"
fi

# Set NODE_ENV if not already set
export NODE_ENV=${NODE_ENV:-$ENVIRONMENT}

echo "Starting Payment Webhook System"
echo "Environment: $NODE_ENV"
echo "Port: ${PORT:-3000}"

# Check if we need to build first
if [[ ! -d "dist" ]] || [[ "$NODE_ENV" == "production" ]]; then
    echo "Building application..."
    npm run build
fi

# Run database migrations if needed
if [[ "$NODE_ENV" != "test" ]]; then
    echo "Running database migrations..."
    npm run migrate || echo "Migration failed or not needed"
fi

# Start the application
if [[ "$NODE_ENV" == "development" ]]; then
    echo "Starting in development mode..."
    npm run dev
else
    echo "Starting in production mode..."
    npm start
fi
#!/bin/bash

# Deployment script for payment webhook system
set -e

# Configuration
ENVIRONMENT=${1:-production}
IMAGE_NAME="payment-webhook-system"
CONTAINER_NAME="payment-webhook-app"

echo "🚀 Starting deployment for environment: $ENVIRONMENT"

# Validate environment
if [[ ! "$ENVIRONMENT" =~ ^(development|staging|production)$ ]]; then
    echo "❌ Invalid environment. Use: development, staging, or production"
    exit 1
fi

# Check if required environment file exists
ENV_FILE=".env.$ENVIRONMENT"
if [[ ! -f "$ENV_FILE" ]]; then
    echo "❌ Environment file $ENV_FILE not found"
    exit 1
fi

echo "📋 Using environment file: $ENV_FILE"

# Build the Docker image
echo "🔨 Building Docker image..."
docker build -t "$IMAGE_NAME:$ENVIRONMENT" -t "$IMAGE_NAME:latest" .

# Stop existing container if running
if docker ps -q -f name="$CONTAINER_NAME" | grep -q .; then
    echo "🛑 Stopping existing container..."
    docker stop "$CONTAINER_NAME"
    docker rm "$CONTAINER_NAME"
fi

# Run database migrations (if needed)
echo "🗄️  Running database migrations..."
docker run --rm \
    --env-file "$ENV_FILE" \
    --network host \
    "$IMAGE_NAME:$ENVIRONMENT" \
    node -e "
        const { exec } = require('child_process');
        exec('npm run migrate', (error, stdout, stderr) => {
            if (error) {
                console.error('Migration failed:', error);
                process.exit(1);
            }
            console.log('Migrations completed:', stdout);
        });
    "

# Start the new container
echo "🚀 Starting new container..."
docker run -d \
    --name "$CONTAINER_NAME" \
    --env-file "$ENV_FILE" \
    --restart unless-stopped \
    -p 3000:3000 \
    "$IMAGE_NAME:$ENVIRONMENT"

# Wait for container to be healthy
echo "⏳ Waiting for application to be ready..."
for i in {1..30}; do
    if curl -f http://localhost:3000/health/ready > /dev/null 2>&1; then
        echo "✅ Application is ready!"
        break
    fi
    if [ $i -eq 30 ]; then
        echo "❌ Application failed to start within 30 seconds"
        docker logs "$CONTAINER_NAME"
        exit 1
    fi
    sleep 1
done

# Show container status
echo "📊 Container status:"
docker ps -f name="$CONTAINER_NAME"

echo "🎉 Deployment completed successfully!"
echo "🌐 Application is running at: http://localhost:3000"
echo "🏥 Health check: http://localhost:3000/health"
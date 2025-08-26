# Payment Webhook System

A TypeScript Node.js application for processing payment events and updating invoice statuses in real-time.

## Project Structure

```
src/
├── controllers/     # HTTP request handlers
├── services/        # Business logic layer
├── repositories/    # Data access layer
├── models/          # Data models and types
├── types/           # TypeScript type definitions
├── middleware/      # Express middleware
├── config/          # Configuration files
├── utils/           # Utility functions
└── test/            # Test setup and utilities
```

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Copy environment variables:
   ```bash
   cp .env.example .env
   ```

3. Build the project:
   ```bash
   npm run build
   ```

## Available Scripts

- `npm run build` - Compile TypeScript to JavaScript
- `npm start` - Run the compiled application
- `npm run dev` - Run in development mode with ts-node
- `npm test` - Run tests
- `npm run test:watch` - Run tests in watch mode
- `npm run test:coverage` - Run tests with coverage report

## Dependencies

- **Express.js** - Web framework
- **PostgreSQL** - Database client (pg)
- **Zod** - Schema validation
- **Winston** - Logging
- **Jest** - Testing framework
- **TypeScript** - Type safety and compilation
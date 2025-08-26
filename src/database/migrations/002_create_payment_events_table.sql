-- Migration: Create payment_events table
-- Description: Creates the payment_events table with foreign key constraints and indexes for idempotency

CREATE TABLE IF NOT EXISTS payment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id VARCHAR(255) UNIQUE NOT NULL,
  type VARCHAR(50) NOT NULL CHECK (type IN ('payment_received', 'payment_refunded')),
  invoice_id UUID NOT NULL REFERENCES invoices(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  processed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for invoice_id lookups (most common query pattern)
CREATE INDEX IF NOT EXISTS idx_payment_events_invoice_id ON payment_events(invoice_id);

-- Create index for event_id lookups (idempotency checks)
CREATE INDEX IF NOT EXISTS idx_payment_events_event_id ON payment_events(event_id);

-- Create composite index for invoice_id and type for efficient sum calculations
CREATE INDEX IF NOT EXISTS idx_payment_events_invoice_type ON payment_events(invoice_id, type);

-- Create index for processed_at for time-based queries
CREATE INDEX IF NOT EXISTS idx_payment_events_processed_at ON payment_events(processed_at);
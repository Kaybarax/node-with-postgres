-- Migration: Create invoices table
-- Description: Creates the invoices table with proper constraints and indexes

CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'partially_paid', 'paid')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for status queries
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);

-- Create index for created_at for time-based queries
CREATE INDEX IF NOT EXISTS idx_invoices_created_at ON invoices(created_at);
-- Migration: Create event_queue table
-- Description: Creates the event_queue table for asynchronous event processing

CREATE TABLE IF NOT EXISTS event_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type VARCHAR(100) NOT NULL,
  payload JSONB NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  attempts INTEGER DEFAULT 0,
  max_attempts INTEGER DEFAULT 3,
  next_retry_at TIMESTAMP WITH TIME ZONE,
  error_message TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create index for status-based queries (most common for queue processing)
CREATE INDEX IF NOT EXISTS idx_event_queue_status ON event_queue(status);

-- Create index for retry scheduling
CREATE INDEX IF NOT EXISTS idx_event_queue_next_retry ON event_queue(next_retry_at) WHERE status = 'failed';

-- Create composite index for efficient queue processing
CREATE INDEX IF NOT EXISTS idx_event_queue_processing ON event_queue(status, created_at) WHERE status IN ('pending', 'failed');

-- Create index for event_type filtering
CREATE INDEX IF NOT EXISTS idx_event_queue_event_type ON event_queue(event_type);
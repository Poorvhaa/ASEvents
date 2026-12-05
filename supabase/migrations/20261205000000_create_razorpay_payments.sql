-- Razorpay Payment Gateway Integration
-- Tables: payment_transactions, payment_webhook_events

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  public_reference TEXT NOT NULL UNIQUE,
  idempotency_key TEXT UNIQUE,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_mobile TEXT NOT NULL,
  payment_purpose TEXT NOT NULL,
  notes TEXT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT UNIQUE,
  payment_method TEXT,
  payment_status TEXT NOT NULL DEFAULT 'created' CHECK (
    payment_status IN (
      'created',
      'pending',
      'authorized',
      'captured',
      'failed',
      'cancelled',
      'partially_refunded',
      'refunded'
    )
  ),
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (
    verification_status IN ('unverified', 'verified', 'failed')
  ),
  payment_environment TEXT NOT NULL CHECK (payment_environment IN ('test', 'live')),
  failure_reason TEXT,
  refund_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount_paise >= 0),
  razorpay_refund_id TEXT,
  settlement_status TEXT NOT NULL DEFAULT 'not_settled',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  captured_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_created_at
  ON public.payment_transactions (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_status
  ON public.payment_transactions (payment_status);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_env
  ON public.payment_transactions (payment_environment);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_public_ref
  ON public.payment_transactions (public_reference);

CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  razorpay_event_id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  payment_environment TEXT NOT NULL CHECK (payment_environment IN ('test', 'live')),
  processing_status TEXT NOT NULL DEFAULT 'received' CHECK (
    processing_status IN ('received', 'processed', 'ignored', 'failed')
  ),
  payload JSONB NOT NULL,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_order_id
  ON public.payment_webhook_events (razorpay_order_id);
CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_payment_id
  ON public.payment_webhook_events (razorpay_payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_webhook_events_created_at
  ON public.payment_webhook_events (created_at DESC);

-- Strict Row Level Security: no public read/write; server uses service_role only
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;

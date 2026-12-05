import { createAdminSupabaseClient } from '@/lib/supabase'
import type {
  PaymentEnvironment,
  PaymentStatus,
  PaymentTransactionRecord,
  PaymentWebhookEventRecord,
  SanitizedPaymentTransaction,
  VerificationStatus,
  WebhookProcessingStatus,
} from './types'

function getDbClient() {
  const client = createAdminSupabaseClient()
  if (!client) {
    throw new Error('Database client is not configured. Check NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.')
  }
  return client
}

export function sanitizeTransactionForClient(
  row: PaymentTransactionRecord
): SanitizedPaymentTransaction {
  return {
    reference: row.public_reference,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerMobile: row.customer_mobile,
    paymentPurpose: row.payment_purpose,
    notes: row.notes,
    amountPaise: row.amount_paise,
    amountInr: (row.amount_paise / 100).toFixed(2),
    currency: row.currency,
    orderId: row.razorpay_order_id,
    paymentId: row.razorpay_payment_id,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    verificationStatus: row.verification_status,
    environment: row.payment_environment,
    failureReason: row.failure_reason,
    refundAmountPaise: row.refund_amount_paise,
    razorpayRefundId: row.razorpay_refund_id,
    settlementStatus: row.settlement_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    capturedAt: row.captured_at,
  }
}

export async function findTransactionByIdempotencyKey(
  idempotencyKey: string,
  environment: PaymentEnvironment
): Promise<PaymentTransactionRecord | null> {
  const db = getDbClient()
  const { data, error } = await db
    .from('payment_transactions')
    .select('*')
    .eq('idempotency_key', idempotencyKey)
    .eq('payment_environment', environment)
    .maybeSingle()

  if (error) throw new Error(`DB lookup failed: ${error.message}`)
  return (data as PaymentTransactionRecord | null) ?? null
}

export async function findTransactionByReference(
  publicReference: string
): Promise<PaymentTransactionRecord | null> {
  const db = getDbClient()
  const { data, error } = await db
    .from('payment_transactions')
    .select('*')
    .eq('public_reference', publicReference)
    .maybeSingle()

  if (error) throw new Error(`DB lookup failed: ${error.message}`)
  return (data as PaymentTransactionRecord | null) ?? null
}

export async function findTransactionByOrderId(
  orderId: string
): Promise<PaymentTransactionRecord | null> {
  const db = getDbClient()
  const { data, error } = await db
    .from('payment_transactions')
    .select('*')
    .eq('razorpay_order_id', orderId)
    .maybeSingle()

  if (error) throw new Error(`DB lookup failed: ${error.message}`)
  return (data as PaymentTransactionRecord | null) ?? null
}

export async function findTransactionByPaymentId(
  paymentId: string
): Promise<PaymentTransactionRecord | null> {
  const db = getDbClient()
  const { data, error } = await db
    .from('payment_transactions')
    .select('*')
    .eq('razorpay_payment_id', paymentId)
    .maybeSingle()

  if (error) throw new Error(`DB lookup failed: ${error.message}`)
  return (data as PaymentTransactionRecord | null) ?? null
}

export async function createPaymentTransaction(input: {
  publicReference: string
  idempotencyKey?: string
  customerName: string
  customerEmail: string
  customerMobile: string
  paymentPurpose: string
  notes?: string
  amountPaise: number
  currency: string
  razorpayOrderId: string
  paymentEnvironment: PaymentEnvironment
}): Promise<PaymentTransactionRecord> {
  const db = getDbClient()
  const { data, error } = await db
    .from('payment_transactions')
    .insert({
      public_reference: input.publicReference,
      idempotency_key: input.idempotencyKey || null,
      customer_name: input.customerName,
      customer_email: input.customerEmail,
      customer_mobile: input.customerMobile,
      payment_purpose: input.paymentPurpose,
      notes: input.notes || null,
      amount_paise: input.amountPaise,
      currency: input.currency,
      razorpay_order_id: input.razorpayOrderId,
      payment_status: 'created',
      verification_status: 'unverified',
      payment_environment: input.paymentEnvironment,
    })
    .select('*')
    .single()

  if (error || !data) {
    throw new Error(`Failed to insert payment transaction: ${error?.message || 'Unknown error'}`)
  }

  return data as PaymentTransactionRecord
}

export async function updatePaymentTransaction(
  id: string,
  patch: Partial<{
    razorpay_payment_id: string
    payment_method: string | null
    payment_status: PaymentStatus
    verification_status: VerificationStatus
    failure_reason: string | null
    refund_amount_paise: number
    razorpay_refund_id: string | null
    settlement_status: string
    captured_at: string | null
  }>
): Promise<PaymentTransactionRecord> {
  const db = getDbClient()
  const { data, error } = await db
    .from('payment_transactions')
    .update({
      ...patch,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single()

  if (error || !data) {
    throw new Error(`Failed to update payment transaction: ${error?.message || 'Unknown error'}`)
  }

  return data as PaymentTransactionRecord
}

export async function findWebhookEventByEventId(
  razorpayEventId: string
): Promise<PaymentWebhookEventRecord | null> {
  const db = getDbClient()
  const { data, error } = await db
    .from('payment_webhook_events')
    .select('*')
    .eq('razorpay_event_id', razorpayEventId)
    .maybeSingle()

  if (error) throw new Error(`Webhook lookup failed: ${error.message}`)
  return (data as PaymentWebhookEventRecord | null) ?? null
}

export async function insertWebhookEvent(input: {
  razorpayEventId: string
  eventType: string
  razorpayOrderId?: string | null
  razorpayPaymentId?: string | null
  paymentEnvironment: PaymentEnvironment
  payload: Record<string, unknown>
}): Promise<PaymentWebhookEventRecord> {
  const db = getDbClient()
  const { data, error } = await db
    .from('payment_webhook_events')
    .insert({
      razorpay_event_id: input.razorpayEventId,
      event_type: input.eventType,
      razorpay_order_id: input.razorpayOrderId || null,
      razorpay_payment_id: input.razorpayPaymentId || null,
      payment_environment: input.paymentEnvironment,
      processing_status: 'received',
      payload: input.payload,
    })
    .select('*')
    .single()

  if (error || !data) {
    throw new Error(`Failed to log webhook event: ${error?.message || 'Unknown error'}`)
  }

  return data as PaymentWebhookEventRecord
}

export async function updateWebhookEventStatus(
  id: string,
  status: WebhookProcessingStatus,
  errorMessage?: string
): Promise<void> {
  const db = getDbClient()
  const { error } = await db
    .from('payment_webhook_events')
    .update({
      processing_status: status,
      error_message: errorMessage || null,
      processed_at: new Date().toISOString(),
    })
    .eq('id', id)

  if (error) {
    throw new Error(`Failed to update webhook status: ${error.message}`)
  }
}

export async function listPaymentTransactionsForAdmin(filters: {
  status?: string
  environment?: string
  reference?: string
  fromDate?: string
  toDate?: string
  limit?: number
}): Promise<PaymentTransactionRecord[]> {
  const db = getDbClient()
  let query = db
    .from('payment_transactions')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(filters.limit ?? 100)

  if (filters.status) query = query.eq('payment_status', filters.status)
  if (filters.environment) query = query.eq('payment_environment', filters.environment)
  if (filters.reference) query = query.ilike('public_reference', `%${filters.reference}%`)
  if (filters.fromDate) query = query.gte('created_at', filters.fromDate)
  if (filters.toDate) query = query.lte('created_at', filters.toDate)

  const { data, error } = await query
  if (error) throw new Error(`Failed to list payment transactions: ${error.message}`)
  return (data as PaymentTransactionRecord[]) || []
}

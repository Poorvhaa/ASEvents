import { createRazorpayClient } from './razorpay-client'
import { resolveNextPaymentStatus } from './state'
import {
  sanitizeTransactionForClient,
  updatePaymentTransaction,
} from './repository'
import type { PaymentStatus, PaymentTransactionRecord, SanitizedPaymentTransaction } from './types'

export interface RazorpayPaymentEntity {
  id: string
  order_id?: string | null
  amount: number
  currency: string
  status: string
  method?: string | null
  error_description?: string | null
  error_reason?: string | null
  captured?: boolean
  amount_refunded?: number
}

export function mapRazorpayStatusToInternal(entity: RazorpayPaymentEntity): PaymentStatus {
  const status = (entity.status || '').toLowerCase()
  const refunded = Number(entity.amount_refunded || 0)

  if (status === 'refunded' || (refunded > 0 && refunded >= entity.amount)) {
    return 'refunded'
  }
  if (refunded > 0 && refunded < entity.amount) {
    return 'partially_refunded'
  }
  if (status === 'captured' || entity.captured) {
    return 'captured'
  }
  if (status === 'authorized') {
    return 'authorized'
  }
  if (status === 'failed') {
    return 'failed'
  }
  return 'pending'
}

/**
 * Reconciles a non-finalized transaction against Razorpay's server-side API.
 */
export async function reconcileTransactionWithRazorpay(
  tx: PaymentTransactionRecord
): Promise<SanitizedPaymentTransaction> {
  // Already finalized: return directly
  if (tx.payment_status === 'captured' || tx.payment_status === 'refunded') {
    return sanitizeTransactionForClient(tx)
  }

  if (!tx.razorpay_order_id && !tx.razorpay_payment_id) {
    return sanitizeTransactionForClient(tx)
  }

  const razorpay = createRazorpayClient()
  let bestPayment: RazorpayPaymentEntity | null = null

  if (tx.razorpay_payment_id) {
    const fetched = (await razorpay.payments.fetch(
      tx.razorpay_payment_id
    )) as unknown as RazorpayPaymentEntity
    bestPayment = fetched
  } else if (tx.razorpay_order_id) {
    const orderPayments = (await razorpay.orders.fetchPayments(
      tx.razorpay_order_id
    )) as unknown as { items?: RazorpayPaymentEntity[] }

    const items = orderPayments?.items || []
    // Prefer captured > authorized > latest
    bestPayment =
      items.find((p) => p.status === 'captured') ||
      items.find((p) => p.status === 'authorized') ||
      items[0] ||
      null
  }

  if (!bestPayment) {
    return sanitizeTransactionForClient(tx)
  }

  // Verify order_id, amount, currency match
  if (
    tx.razorpay_order_id &&
    bestPayment.order_id &&
    bestPayment.order_id !== tx.razorpay_order_id
  ) {
    return sanitizeTransactionForClient(tx)
  }

  if (bestPayment.amount !== tx.amount_paise || bestPayment.currency !== tx.currency) {
    return sanitizeTransactionForClient(tx)
  }

  const candidateStatus = mapRazorpayStatusToInternal(bestPayment)
  const nextStatus = resolveNextPaymentStatus(tx.payment_status, candidateStatus)

  const updated = await updatePaymentTransaction(tx.id, {
    razorpay_payment_id: bestPayment.id,
    payment_method: bestPayment.method || tx.payment_method,
    payment_status: nextStatus,
    verification_status:
      nextStatus === 'captured' || nextStatus === 'authorized'
        ? 'verified'
        : tx.verification_status,
    failure_reason:
      nextStatus === 'failed'
        ? bestPayment.error_description || bestPayment.error_reason || tx.failure_reason
        : null,
    refund_amount_paise: Number(bestPayment.amount_refunded || tx.refund_amount_paise || 0),
    captured_at:
      nextStatus === 'captured' && !tx.captured_at
        ? new Date().toISOString()
        : tx.captured_at,
  })

  return sanitizeTransactionForClient(updated)
}

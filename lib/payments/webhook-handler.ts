import { resolveNextPaymentStatus } from './state'
import type { PaymentStatus, PaymentTransactionRecord } from './types'

export interface RazorpayWebhookPayload {
  event: string
  payload?: {
    payment?: {
      entity?: {
        id: string
        order_id?: string | null
        amount?: number
        currency?: string
        status?: string
        method?: string | null
        error_description?: string | null
        error_reason?: string | null
        amount_refunded?: number
      }
    }
    order?: {
      entity?: {
        id: string
        amount?: number
        amount_paid?: number
        status?: string
      }
    }
    refund?: {
      entity?: {
        id: string
        payment_id?: string
        amount?: number
        status?: string
      }
    }
  }
}

export const SUPPORTED_WEBHOOK_EVENTS = new Set([
  'payment.authorized',
  'payment.captured',
  'payment.failed',
  'order.paid',
  'refund.created',
  'refund.processed',
  'refund.failed',
])

export function extractWebhookIdentifiers(payload: RazorpayWebhookPayload): {
  orderId: string | null
  paymentId: string | null
  refundId: string | null
} {
  const paymentEntity = payload.payload?.payment?.entity
  const orderEntity = payload.payload?.order?.entity
  const refundEntity = payload.payload?.refund?.entity

  return {
    orderId: paymentEntity?.order_id || orderEntity?.id || null,
    paymentId: paymentEntity?.id || refundEntity?.payment_id || null,
    refundId: refundEntity?.id || null,
  }
}

/**
 * Computes the safe transaction update patch for a given Razorpay webhook event.
 * Prevents older or out-of-order events from reversing a finalized payment state.
 */
export function computeWebhookTransactionPatch(
  tx: PaymentTransactionRecord,
  payload: RazorpayWebhookPayload
): Partial<{
  razorpay_payment_id: string
  payment_method: string | null
  payment_status: PaymentStatus
  verification_status: 'unverified' | 'verified' | 'failed'
  failure_reason: string | null
  refund_amount_paise: number
  razorpay_refund_id: string | null
  captured_at: string | null
}> | null {
  const event = payload.event
  const paymentEntity = payload.payload?.payment?.entity
  const refundEntity = payload.payload?.refund?.entity

  if (!SUPPORTED_WEBHOOK_EVENTS.has(event)) {
    return null
  }

  switch (event) {
    case 'payment.authorized': {
      const nextStatus = resolveNextPaymentStatus(tx.payment_status, 'authorized')
      return {
        ...(paymentEntity?.id ? { razorpay_payment_id: paymentEntity.id } : {}),
        ...(paymentEntity?.method ? { payment_method: paymentEntity.method } : {}),
        payment_status: nextStatus,
        verification_status:
          tx.verification_status === 'verified' ? 'verified' : 'verified',
      }
    }

    case 'payment.captured':
    case 'order.paid': {
      const nextStatus = resolveNextPaymentStatus(tx.payment_status, 'captured')
      return {
        ...(paymentEntity?.id ? { razorpay_payment_id: paymentEntity.id } : {}),
        ...(paymentEntity?.method ? { payment_method: paymentEntity.method } : {}),
        payment_status: nextStatus,
        verification_status: 'verified',
        failure_reason: null,
        captured_at: tx.captured_at || new Date().toISOString(),
      }
    }

    case 'payment.failed': {
      const nextStatus = resolveNextPaymentStatus(tx.payment_status, 'failed')
      // If transaction is already captured/refunded, do not overwrite failure_reason or regress status
      if (nextStatus !== 'failed') {
        return null
      }
      return {
        ...(paymentEntity?.id ? { razorpay_payment_id: paymentEntity.id } : {}),
        ...(paymentEntity?.method ? { payment_method: paymentEntity.method } : {}),
        payment_status: nextStatus,
        failure_reason:
          paymentEntity?.error_description ||
          paymentEntity?.error_reason ||
          'Payment failed at gateway.',
      }
    }

    case 'refund.created':
    case 'refund.processed': {
      const refundAmount = Number(refundEntity?.amount || 0)
      const totalRefunded = Math.max(
        tx.refund_amount_paise || 0,
        Number(paymentEntity?.amount_refunded || 0),
        refundAmount
      )
      const candidate: PaymentStatus =
        totalRefunded >= tx.amount_paise ? 'refunded' : 'partially_refunded'
      const nextStatus = resolveNextPaymentStatus(tx.payment_status, candidate)

      return {
        payment_status: nextStatus,
        refund_amount_paise: totalRefunded,
        ...(refundEntity?.id ? { razorpay_refund_id: refundEntity.id } : {}),
      }
    }

    case 'refund.failed': {
      // Do not regress captured status; record refund failure note if not already refunded
      if (tx.payment_status === 'refunded') return null
      return {
        ...(refundEntity?.id ? { razorpay_refund_id: refundEntity.id } : {}),
        failure_reason: 'Refund processing failed. Check Razorpay Dashboard.',
      }
    }

    default:
      return null
  }
}

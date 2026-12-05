import type { PaymentStatus } from './types'

/**
 * Defines allowed payment status transitions so out-of-order webhooks or
 * dismissed checkouts can never regress a finalized payment state.
 */
const STATUS_RANK: Record<PaymentStatus, number> = {
  created: 10,
  pending: 20,
  cancelled: 25,
  failed: 30,
  authorized: 40,
  captured: 50,
  partially_refunded: 60,
  refunded: 70,
}

const FINALIZED_STATES = new Set<PaymentStatus>([
  'captured',
  'partially_refunded',
  'refunded',
])

export function canTransitionPaymentStatus(
  current: PaymentStatus,
  next: PaymentStatus
): boolean {
  if (current === next) return true

  // Never allow a finalized payment to regress to created/pending/cancelled/failed/authorized
  if (FINALIZED_STATES.has(current) && !FINALIZED_STATES.has(next)) {
    return false
  }

  // Never allow refunded to regress to partially_refunded or captured
  if (current === 'refunded' && next !== 'refunded') {
    return false
  }

  // Never allow partially_refunded to regress to captured
  if (current === 'partially_refunded' && next === 'captured') {
    return false
  }

  // Allow failed/cancelled -> authorized/captured if a delayed webhook or reconciliation confirms success
  if (
    (current === 'failed' || current === 'cancelled') &&
    (next === 'authorized' || next === 'captured')
  ) {
    return true
  }

  return STATUS_RANK[next] >= STATUS_RANK[current]
}

export function resolveNextPaymentStatus(
  current: PaymentStatus,
  candidate: PaymentStatus
): PaymentStatus {
  return canTransitionPaymentStatus(current, candidate) ? candidate : current
}

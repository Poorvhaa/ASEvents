import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { checkRateLimit } from '@/lib/api-security'
import { authorizePaymentRequest } from '@/lib/payments/auth'
import { reconcileTransactionWithRazorpay } from '@/lib/payments/reconcile'
import {
  findTransactionByReference,
  sanitizeTransactionForClient,
  updatePaymentTransaction,
} from '@/lib/payments/repository'
import { canTransitionPaymentStatus } from '@/lib/payments/state'

const cancelSchema = z.object({
  reference: z.string().trim().min(6).max(64),
  reason: z.string().trim().max(200).optional(),
})

export async function POST(request: NextRequest) {
  const rateLimited = checkRateLimit(request, 'payments-cancel', 20)
  if (rateLimited) return rateLimited

  const authResult = authorizePaymentRequest(request)
  if (!authResult.authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = await request.json()
    const parsed = cancelSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid cancellation request.' }, { status: 400 })
    }

    const tx = await findTransactionByReference(parsed.data.reference)
    if (!tx) {
      return NextResponse.json({ error: 'Transaction not found.' }, { status: 404 })
    }

    // Reconcile first in case a payment already succeeded via Razorpay/webhook
    const reconciled = await reconcileTransactionWithRazorpay(tx)
    if (
      reconciled.paymentStatus === 'captured' ||
      reconciled.paymentStatus === 'authorized' ||
      reconciled.paymentStatus === 'refunded' ||
      reconciled.paymentStatus === 'partially_refunded'
    ) {
      return NextResponse.json({ transaction: reconciled })
    }

    if (!canTransitionPaymentStatus(tx.payment_status, 'cancelled')) {
      return NextResponse.json({ transaction: sanitizeTransactionForClient(tx) })
    }

    const updated = await updatePaymentTransaction(tx.id, {
      payment_status: 'cancelled',
      failure_reason: parsed.data.reason || 'Checkout dismissed by user.',
    })

    return NextResponse.json({ transaction: sanitizeTransactionForClient(updated) })
  } catch (error) {
    console.error(
      '[Payments Cancel] Error:',
      error instanceof Error ? error.message : 'Unknown error'
    )
    return NextResponse.json(
      { error: 'Unable to update transaction cancellation.' },
      { status: 500 }
    )
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit } from '@/lib/api-security'
import { authorizePaymentRequest } from '@/lib/payments/auth'
import { getRazorpayConfig } from '@/lib/payments/config'
import { reconcileTransactionWithRazorpay } from '@/lib/payments/reconcile'
import {
  findTransactionByReference,
  sanitizeTransactionForClient,
} from '@/lib/payments/repository'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ reference: string }> }
) {
  const rateLimited = checkRateLimit(request, 'payments-status', 30)
  if (rateLimited) return rateLimited

  const authResult = authorizePaymentRequest(request)
  if (!authResult.authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const { reference } = await context.params
    const cleanRef = (reference || '').trim()
    if (!cleanRef || !/^ASE-PAY-[A-F0-9]+$/i.test(cleanRef)) {
      return NextResponse.json({ error: 'Invalid transaction reference.' }, { status: 400 })
    }

    const tx = await findTransactionByReference(cleanRef)
    if (!tx) {
      return NextResponse.json({ error: 'Transaction not found.' }, { status: 404 })
    }

    const config = getRazorpayConfig()
    if (tx.payment_environment !== config.mode) {
      return NextResponse.json({ error: 'Transaction not found in current mode.' }, { status: 404 })
    }

    // If non-finalized, reconcile against Razorpay's API
    const shouldReconcile =
      tx.payment_status === 'created' ||
      tx.payment_status === 'pending' ||
      tx.payment_status === 'authorized'

    const sanitized = shouldReconcile
      ? await reconcileTransactionWithRazorpay(tx)
      : sanitizeTransactionForClient(tx)

    return NextResponse.json({ transaction: sanitized })
  } catch (error) {
    console.error(
      '[Payments Status] Error:',
      error instanceof Error ? error.message : 'Unknown error'
    )
    return NextResponse.json(
      { error: 'Unable to retrieve transaction status.' },
      { status: 500 }
    )
  }
}

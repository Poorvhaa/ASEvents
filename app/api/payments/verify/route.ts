import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit } from '@/lib/api-security'
import { authorizePaymentRequest } from '@/lib/payments/auth'
import { getRazorpayConfig, validateRazorpayConfig } from '@/lib/payments/config'
import { verifyRazorpayPaymentSignature } from '@/lib/payments/crypto'
import { createRazorpayClient } from '@/lib/payments/razorpay-client'
import {
  mapRazorpayStatusToInternal,
  type RazorpayPaymentEntity,
} from '@/lib/payments/reconcile'
import {
  findTransactionByReference,
  sanitizeTransactionForClient,
  updatePaymentTransaction,
} from '@/lib/payments/repository'
import { resolveNextPaymentStatus } from '@/lib/payments/state'
import { verifyPaymentInputSchema } from '@/lib/payments/validation'

export async function POST(request: NextRequest) {
  const rateLimited = checkRateLimit(request, 'payments-verify', 25)
  if (rateLimited) return rateLimited

  const authResult = authorizePaymentRequest(request)
  if (!authResult.authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const config = getRazorpayConfig()
  const configCheck = validateRazorpayConfig(config)
  if (!configCheck.valid) {
    return NextResponse.json(
      { error: 'Payment gateway is not configured on the server.' },
      { status: 503 }
    )
  }

  try {
    const rawBody = await request.json()
    const parsed = verifyPaymentInputSchema.safeParse(rawBody)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid verification payload.' },
        { status: 400 }
      )
    }

    const { reference, razorpay_order_id, razorpay_payment_id, razorpay_signature } = parsed.data

    const tx = await findTransactionByReference(reference)
    if (!tx) {
      return NextResponse.json({ error: 'Transaction not found.' }, { status: 404 })
    }

    if (tx.payment_environment !== config.mode) {
      return NextResponse.json(
        { error: 'Transaction environment mismatch.' },
        { status: 400 }
      )
    }

    // Must match the server-stored order ID
    if (!tx.razorpay_order_id || tx.razorpay_order_id !== razorpay_order_id) {
      await updatePaymentTransaction(tx.id, {
        verification_status: 'failed',
        failure_reason: 'Order ID mismatch during verification.',
      })
      return NextResponse.json(
        { error: 'Order ID mismatch. Verification failed.' },
        { status: 400 }
      )
    }

    // Verify HMAC-SHA256 using server-stored order_id + "|" + razorpay_payment_id
    const signatureValid = verifyRazorpayPaymentSignature({
      serverOrderId: tx.razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      razorpaySignature: razorpay_signature,
      keySecret: config.keySecret,
    })

    if (!signatureValid) {
      await updatePaymentTransaction(tx.id, {
        verification_status: 'failed',
        failure_reason: 'Invalid Razorpay payment signature.',
      })
      return NextResponse.json(
        { error: 'Payment signature verification failed.' },
        { status: 400 }
      )
    }

    // Retrieve authoritative payment details directly from Razorpay
    const razorpay = createRazorpayClient()
    const rpPayment = (await razorpay.payments.fetch(
      razorpay_payment_id
    )) as unknown as RazorpayPaymentEntity

    if (rpPayment.order_id !== tx.razorpay_order_id) {
      await updatePaymentTransaction(tx.id, {
        verification_status: 'failed',
        failure_reason: 'Razorpay payment order association mismatch.',
      })
      return NextResponse.json(
        { error: 'Payment does not belong to this order.' },
        { status: 400 }
      )
    }

    if (rpPayment.amount !== tx.amount_paise || rpPayment.currency !== tx.currency) {
      await updatePaymentTransaction(tx.id, {
        verification_status: 'failed',
        failure_reason: 'Amount or currency mismatch detected.',
      })
      return NextResponse.json(
        { error: 'Payment amount or currency mismatch.' },
        { status: 400 }
      )
    }

    const candidateStatus = mapRazorpayStatusToInternal(rpPayment)
    const nextStatus = resolveNextPaymentStatus(tx.payment_status, candidateStatus)

    const updated = await updatePaymentTransaction(tx.id, {
      razorpay_payment_id: rpPayment.id,
      payment_method: rpPayment.method || tx.payment_method,
      payment_status: nextStatus,
      verification_status: 'verified',
      failure_reason:
        nextStatus === 'failed'
          ? rpPayment.error_description || rpPayment.error_reason || 'Payment failed.'
          : null,
      captured_at:
        nextStatus === 'captured' && !tx.captured_at
          ? new Date().toISOString()
          : tx.captured_at,
    })

    return NextResponse.json({
      verified: true,
      transaction: sanitizeTransactionForClient(updated),
    })
  } catch (error) {
    console.error(
      '[Payments Verify] Error:',
      error instanceof Error ? error.message : 'Unknown error'
    )
    return NextResponse.json(
      { error: 'Unable to verify payment right now.' },
      { status: 500 }
    )
  }
}

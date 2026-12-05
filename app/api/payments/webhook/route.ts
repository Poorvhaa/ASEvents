import { NextRequest, NextResponse } from 'next/server'
import { getRazorpayConfig } from '@/lib/payments/config'
import { verifyRazorpayWebhookSignature } from '@/lib/payments/crypto'
import {
  findTransactionByOrderId,
  findTransactionByPaymentId,
  findWebhookEventByEventId,
  insertWebhookEvent,
  updatePaymentTransaction,
  updateWebhookEventStatus,
} from '@/lib/payments/repository'
import {
  computeWebhookTransactionPatch,
  extractWebhookIdentifiers,
  SUPPORTED_WEBHOOK_EVENTS,
  type RazorpayWebhookPayload,
} from '@/lib/payments/webhook-handler'

export async function POST(request: NextRequest) {
  const config = getRazorpayConfig()
  if (!config.webhookSecret) {
    return NextResponse.json(
      { error: 'Webhook secret is not configured.' },
      { status: 503 }
    )
  }

  let rawBody: string
  try {
    rawBody = await request.text()
  } catch {
    return NextResponse.json({ error: 'Unable to read request body.' }, { status: 400 })
  }

  const signature = request.headers.get('x-razorpay-signature')
  const isValidSignature = verifyRazorpayWebhookSignature({
    rawBody,
    signatureHeader: signature,
    webhookSecret: config.webhookSecret,
  })

  if (!isValidSignature) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 })
  }

  let payload: RazorpayWebhookPayload
  try {
    payload = JSON.parse(rawBody) as RazorpayWebhookPayload
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const eventId =
    request.headers.get('x-razorpay-event-id') ||
    `${payload.event}:${extractWebhookIdentifiers(payload).paymentId || extractWebhookIdentifiers(payload).orderId || 'unknown'}`

  const existingEvent = await findWebhookEventByEventId(eventId)
  if (existingEvent) {
    return NextResponse.json({ received: true, deduplicated: true })
  }

  const { orderId, paymentId } = extractWebhookIdentifiers(payload)

  const loggedEvent = await insertWebhookEvent({
    razorpayEventId: eventId,
    eventType: payload.event || 'unknown',
    razorpayOrderId: orderId,
    razorpayPaymentId: paymentId,
    paymentEnvironment: config.mode,
    payload: payload as unknown as Record<string, unknown>,
  })

  try {
    if (!SUPPORTED_WEBHOOK_EVENTS.has(payload.event)) {
      await updateWebhookEventStatus(loggedEvent.id, 'ignored')
      return NextResponse.json({ received: true, status: 'ignored' })
    }

    const tx =
      (orderId ? await findTransactionByOrderId(orderId) : null) ||
      (paymentId ? await findTransactionByPaymentId(paymentId) : null)

    if (!tx) {
      await updateWebhookEventStatus(
        loggedEvent.id,
        'ignored',
        'No matching transaction found.'
      )
      return NextResponse.json({ received: true, status: 'ignored' })
    }

    // Do not mix Test and Live mode records
    if (tx.payment_environment !== config.mode) {
      await updateWebhookEventStatus(
        loggedEvent.id,
        'ignored',
        'Environment mismatch between webhook config and transaction.'
      )
      return NextResponse.json({ received: true, status: 'ignored' })
    }

    const patch = computeWebhookTransactionPatch(tx, payload)
    if (patch) {
      await updatePaymentTransaction(tx.id, patch)
    }

    await updateWebhookEventStatus(loggedEvent.id, 'processed')
    return NextResponse.json({ received: true, status: 'processed' })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Webhook processing failed'
    await updateWebhookEventStatus(loggedEvent.id, 'failed', message).catch(() => {})
    console.error('[Payments Webhook] Processing error:', message)
    return NextResponse.json({ error: 'Webhook processing failed.' }, { status: 500 })
  }
}

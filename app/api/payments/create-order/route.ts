import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit } from '@/lib/api-security'
import { authorizePaymentRequest } from '@/lib/payments/auth'
import {
  getRazorpayConfig,
  isNewPaymentInitiationAllowed,
  validateRazorpayConfig,
} from '@/lib/payments/config'
import { generatePublicReference } from '@/lib/payments/crypto'
import { createRazorpayClient } from '@/lib/payments/razorpay-client'
import {
  createPaymentTransaction,
  findTransactionByIdempotencyKey,
} from '@/lib/payments/repository'
import {
  createOrderInputSchema,
  parseInrToPaise,
  redactPiiForLog,
  sanitizeCustomerInput,
} from '@/lib/payments/validation'

export async function POST(request: NextRequest) {
  const rateLimited = checkRateLimit(request, 'payments-create-order', 15)
  if (rateLimited) return rateLimited

  const authResult = authorizePaymentRequest(request)
  if (!authResult.authorized) {
    return NextResponse.json(
      { error: 'Authentication or a valid demo invitation is required to initiate payments.' },
      { status: 401 }
    )
  }

  const config = getRazorpayConfig()
  const configCheck = validateRazorpayConfig(config)
  if (!configCheck.valid) {
    return NextResponse.json(
      { error: 'Payment gateway is not properly configured on the server.' },
      { status: 503 }
    )
  }

  const initiation = isNewPaymentInitiationAllowed(config)
  if (!initiation.allowed) {
    return NextResponse.json(
      { error: initiation.reason || 'Live payments are currently disabled.' },
      { status: 503 }
    )
  }

  try {
    const rawBody = await request.json()
    const parsed = createOrderInputSchema.safeParse(rawBody)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid payment request.' },
        { status: 400 }
      )
    }

    const amountResult = parseInrToPaise(
      parsed.data.amountInr,
      config.minAmountInr,
      config.maxAmountInr
    )
    if (!amountResult.ok) {
      return NextResponse.json({ error: amountResult.error }, { status: 400 })
    }

    const customer = sanitizeCustomerInput(parsed.data)
    const idempotencyKey = parsed.data.idempotencyKey

    // Prevent duplicate order creation for the same idempotency key
    if (idempotencyKey) {
      const existing = await findTransactionByIdempotencyKey(idempotencyKey, config.mode)
      if (existing && existing.razorpay_order_id) {
        return NextResponse.json({
          orderId: existing.razorpay_order_id,
          keyId: config.keyId,
          currency: existing.currency,
          amountPaise: existing.amount_paise,
          amountInr: (existing.amount_paise / 100).toFixed(2),
          reference: existing.public_reference,
          environment: existing.payment_environment,
          merchantName: config.merchantName,
          deduplicated: true,
        })
      }
    }

    const publicReference = generatePublicReference()
    const razorpay = createRazorpayClient()

    const order = await razorpay.orders.create({
      amount: amountResult.paise,
      currency: 'INR',
      receipt: publicReference,
      notes: {
        public_reference: publicReference,
        payment_purpose: customer.purpose,
        environment: config.mode,
        ...(customer.notes ? { customer_notes: customer.notes.slice(0, 200) } : {}),
      },
    })

    const tx = await createPaymentTransaction({
      publicReference,
      idempotencyKey,
      customerName: customer.fullName,
      customerEmail: customer.email,
      customerMobile: customer.mobile,
      paymentPurpose: customer.purpose,
      notes: customer.notes,
      amountPaise: amountResult.paise,
      currency: 'INR',
      razorpayOrderId: order.id,
      paymentEnvironment: config.mode,
    })

    console.info('[Payments] Order created', {
      reference: tx.public_reference,
      environment: config.mode,
      amountPaise: tx.amount_paise,
      customer: redactPiiForLog({
        name: customer.fullName,
        email: customer.email,
        mobile: customer.mobile,
      }),
    })

    return NextResponse.json({
      orderId: order.id,
      keyId: config.keyId,
      currency: tx.currency,
      amountPaise: tx.amount_paise,
      amountInr: (tx.amount_paise / 100).toFixed(2),
      reference: tx.public_reference,
      environment: tx.payment_environment,
      merchantName: config.merchantName,
      deduplicated: false,
    })
  } catch (error) {
    console.error(
      '[Payments Create Order] Error:',
      error instanceof Error ? error.message : 'Unknown error'
    )
    return NextResponse.json(
      { error: 'Unable to initiate payment order. Please try again.' },
      { status: 500 }
    )
  }
}

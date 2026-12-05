import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  getRazorpayConfig,
  isNewPaymentInitiationAllowed,
  validateRazorpayConfig,
} from '../lib/payments/config'
import {
  computeHmacSha256Hex,
  generatePublicReference,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../lib/payments/crypto'
import {
  createOrderInputSchema,
  parseInrToPaise,
  redactPiiForLog,
} from '../lib/payments/validation'
import {
  canTransitionPaymentStatus,
  resolveNextPaymentStatus,
} from '../lib/payments/state'
import { computeWebhookTransactionPatch } from '../lib/payments/webhook-handler'
import { createInviteToken, verifyInviteToken } from '../lib/payments/auth'
import type { PaymentTransactionRecord } from '../lib/payments/types'

describe('parseInrToPaise', () => {
  it('converts valid INR amounts to exact integer paise without float rounding bugs', () => {
    const res1 = parseInrToPaise('10', 1, 1000)
    assert.equal(res1.ok, true)
    if (res1.ok) assert.equal(res1.paise, 1000)

    const res2 = parseInrToPaise('19.99', 1, 1000)
    assert.equal(res2.ok, true)
    if (res2.ok) assert.equal(res2.paise, 1999)

    const res3 = parseInrToPaise(100, 1, 1000)
    assert.equal(res3.ok, true)
    if (res3.ok) assert.equal(res3.paise, 10000)
  })

  it('rejects zero, negative, invalid decimals, and out-of-range amounts', () => {
    assert.equal(parseInrToPaise('0', 1, 1000).ok, false)
    assert.equal(parseInrToPaise('-10', 1, 1000).ok, false)
    assert.equal(parseInrToPaise('10.123', 1, 1000).ok, false)
    assert.equal(parseInrToPaise('0.50', 1, 1000).ok, false)
    assert.equal(parseInrToPaise('1000.01', 1, 1000).ok, false)
    assert.equal(parseInrToPaise(Number.NaN, 1, 1000).ok, false)
  })
})

describe('createOrderInputSchema', () => {
  it('accepts valid customer payload and rejects invalid inputs', () => {
    const valid = createOrderInputSchema.safeParse({
      fullName: 'Aarav Shah',
      email: 'aarav@example.com',
      mobile: '+91 9876543210',
      amountInr: '10',
      purpose: 'Razorpay Demo',
      notes: 'Test note',
      acknowledged: true,
    })
    assert.equal(valid.success, true)

    const unacknowledged = createOrderInputSchema.safeParse({
      fullName: 'Aarav Shah',
      email: 'aarav@example.com',
      mobile: '9876543210',
      amountInr: '10',
      purpose: 'Razorpay Demo',
      acknowledged: false,
    })
    assert.equal(unacknowledged.success, false)

    const badEmail = createOrderInputSchema.safeParse({
      fullName: 'Aarav Shah',
      email: 'not-an-email',
      mobile: '9876543210',
      amountInr: '10',
      purpose: 'Razorpay Demo',
      acknowledged: true,
    })
    assert.equal(badEmail.success, false)
  })
})

describe('Razorpay config & kill switch', () => {
  it('enforces matching test/live key prefixes and kill switch', () => {
    const mixedTest = getRazorpayConfig({
      RAZORPAY_MODE: 'test',
      RAZORPAY_KEY_ID: 'rzp_live_123',
      RAZORPAY_KEY_SECRET: 'secret',
    } as unknown as NodeJS.ProcessEnv)
    assert.equal(validateRazorpayConfig(mixedTest).valid, false)

    const mixedLive = getRazorpayConfig({
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_test_123',
      RAZORPAY_KEY_SECRET: 'secret',
    } as unknown as NodeJS.ProcessEnv)
    assert.equal(validateRazorpayConfig(mixedLive).valid, false)

    const liveDisabled = getRazorpayConfig({
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_live_123',
      RAZORPAY_KEY_SECRET: 'secret',
      LIVE_PAYMENTS_ENABLED: 'false',
    } as unknown as NodeJS.ProcessEnv)
    assert.equal(validateRazorpayConfig(liveDisabled).valid, true)
    assert.equal(isNewPaymentInitiationAllowed(liveDisabled).allowed, false)

    const liveEnabled = getRazorpayConfig({
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_live_123',
      RAZORPAY_KEY_SECRET: 'secret',
      LIVE_PAYMENTS_ENABLED: 'true',
    } as unknown as NodeJS.ProcessEnv)
    assert.equal(isNewPaymentInitiationAllowed(liveEnabled).allowed, true)
  })
})

describe('Crypto signature verification', () => {
  it('verifies valid payment signatures and rejects tampered ones', () => {
    const secret = 'rzp_test_secret_value'
    const serverOrderId = 'order_123456'
    const paymentId = 'pay_abcdef'
    const validSig = computeHmacSha256Hex(`${serverOrderId}|${paymentId}`, secret)

    assert.equal(
      verifyRazorpayPaymentSignature({
        serverOrderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: validSig,
        keySecret: secret,
      }),
      true
    )

    assert.equal(
      verifyRazorpayPaymentSignature({
        serverOrderId: 'order_tampered',
        razorpayPaymentId: paymentId,
        razorpaySignature: validSig,
        keySecret: secret,
      }),
      false
    )
  })

  it('verifies valid webhook signatures against raw body and rejects invalid ones', () => {
    const webhookSecret = 'whsec_test_123'
    const rawBody = JSON.stringify({ event: 'payment.captured', payload: {} })
    const sig = computeHmacSha256Hex(rawBody, webhookSecret)

    assert.equal(
      verifyRazorpayWebhookSignature({
        rawBody,
        signatureHeader: sig,
        webhookSecret,
      }),
      true
    )

    assert.equal(
      verifyRazorpayWebhookSignature({
        rawBody: rawBody + ' ',
        signatureHeader: sig,
        webhookSecret,
      }),
      false
    )
  })

  it('generates unpredictable public references', () => {
    const a = generatePublicReference()
    const b = generatePublicReference()
    assert.match(a, /^ASE-PAY-[A-F0-9]{20}$/)
    assert.notEqual(a, b)
  })
})

describe('Payment state machine & out-of-order webhooks', () => {
  it('prevents finalized captured/refunded states from regressing', () => {
    assert.equal(canTransitionPaymentStatus('captured', 'failed'), false)
    assert.equal(canTransitionPaymentStatus('captured', 'cancelled'), false)
    assert.equal(canTransitionPaymentStatus('captured', 'authorized'), false)
    assert.equal(canTransitionPaymentStatus('refunded', 'partially_refunded'), false)
    assert.equal(resolveNextPaymentStatus('cancelled', 'captured'), 'captured')
  })

  it('ignores out-of-order payment.failed when transaction is already captured', () => {
    const capturedTx: PaymentTransactionRecord = {
      id: 'tx-1',
      public_reference: 'ASE-PAY-TEST1234567890ABCD',
      idempotency_key: null,
      customer_name: 'Test User',
      customer_email: 'test@example.com',
      customer_mobile: '9876543210',
      payment_purpose: 'Demo',
      notes: null,
      amount_paise: 1000,
      currency: 'INR',
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_123',
      payment_method: 'upi',
      payment_status: 'captured',
      verification_status: 'verified',
      payment_environment: 'test',
      failure_reason: null,
      refund_amount_paise: 0,
      razorpay_refund_id: null,
      settlement_status: 'not_settled',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      captured_at: new Date().toISOString(),
    }

    const patch = computeWebhookTransactionPatch(capturedTx, {
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_123',
            order_id: 'order_123',
            error_description: 'Delayed failure event',
          },
        },
      },
    })

    assert.equal(patch, null)

    const refundPatch = computeWebhookTransactionPatch(capturedTx, {
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_123',
            payment_id: 'pay_123',
            amount: 1000,
          },
        },
      },
    })
    assert.equal(refundPatch?.payment_status, 'refunded')
    assert.equal(refundPatch?.refund_amount_paise, 1000)
  })
})

describe('Invitation tokens & PII redaction', () => {
  it('creates and verifies expiring invite tokens and rejects tampered tokens', () => {
    const env = { PAYMENT_INVITE_SECRET: 'super-secret-invite-key' } as unknown as NodeJS.ProcessEnv
    const { token } = createInviteToken({ expiresInMinutes: 30, label: 'VIP Reviewer' }, env)

    const verified = verifyInviteToken(token, env)
    assert.equal(verified.valid, true)
    assert.equal(verified.payload?.label, 'VIP Reviewer')

    const tampered = `${token}x`
    assert.equal(verifyInviteToken(tampered, env).valid, false)
  })

  it('redacts PII fields for server logs', () => {
    const redacted = redactPiiForLog({
      name: 'Aarav Shah',
      email: 'aarav@example.com',
      mobile: '+91 9876543210',
    })
    assert.equal(redacted.email, 'aa***@example.com')
    assert.equal(redacted.mobile, '******3210')
    assert.equal(redacted.name, 'Aa***')
  })
})

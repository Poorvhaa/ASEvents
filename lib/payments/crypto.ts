import crypto from 'node:crypto'

/**
 * Constant-time hex string comparison to prevent timing attacks.
 */
export function constantTimeHexEquals(a: string, b: string): boolean {
  if (!a || !b) return false
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

/**
 * Computes HMAC-SHA256 hex digest.
 */
export function computeHmacSha256Hex(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex')
}

/**
 * Verifies Razorpay Checkout payment signature using the server-stored order ID.
 * Input format required by Razorpay: `${serverOrderId}|${razorpayPaymentId}`
 */
export function verifyRazorpayPaymentSignature(params: {
  serverOrderId: string
  razorpayPaymentId: string
  razorpaySignature: string
  keySecret: string
}): boolean {
  const { serverOrderId, razorpayPaymentId, razorpaySignature, keySecret } = params
  if (!serverOrderId || !razorpayPaymentId || !razorpaySignature || !keySecret) {
    return false
  }
  const expected = computeHmacSha256Hex(`${serverOrderId}|${razorpayPaymentId}`, keySecret)
  return constantTimeHexEquals(expected, razorpaySignature.trim())
}

/**
 * Verifies Razorpay Webhook X-Razorpay-Signature against the raw request body.
 */
export function verifyRazorpayWebhookSignature(params: {
  rawBody: string
  signatureHeader: string | null | undefined
  webhookSecret: string
}): boolean {
  const { rawBody, signatureHeader, webhookSecret } = params
  if (!rawBody || !signatureHeader || !webhookSecret) {
    return false
  }
  const expected = computeHmacSha256Hex(rawBody, webhookSecret)
  return constantTimeHexEquals(expected, signatureHeader.trim())
}

/**
 * Generates an unpredictable public transaction reference (e.g., ASE-PAY-9F3A2C1B8D4E7A01).
 */
export function generatePublicReference(): string {
  return `ASE-PAY-${crypto.randomBytes(10).toString('hex').toUpperCase()}`
}

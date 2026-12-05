import type { PaymentEnvironment } from './types'

export interface RazorpayRuntimeConfig {
  mode: PaymentEnvironment
  keyId: string
  keySecret: string
  webhookSecret: string
  minAmountInr: number
  maxAmountInr: number
  livePaymentsEnabled: boolean
  merchantName: string
  appBaseUrl: string
}

export interface ConfigValidationResult {
  valid: boolean
  errors: string[]
}

function parsePositiveNumber(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export function getRazorpayConfig(env: NodeJS.ProcessEnv = process.env): RazorpayRuntimeConfig {
  const rawMode = (env.RAZORPAY_MODE || 'test').trim().toLowerCase()
  const mode: PaymentEnvironment = rawMode === 'live' ? 'live' : 'test'

  const minAmountInr = parsePositiveNumber(env.PAYMENT_MIN_AMOUNT_INR, 1)
  const maxAmountInr = parsePositiveNumber(env.PAYMENT_MAX_AMOUNT_INR, 1000)

  return {
    mode,
    keyId: (env.RAZORPAY_KEY_ID || '').trim(),
    keySecret: (env.RAZORPAY_KEY_SECRET || '').trim(),
    webhookSecret: (env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
    minAmountInr,
    maxAmountInr: Math.max(minAmountInr, maxAmountInr),
    livePaymentsEnabled: env.LIVE_PAYMENTS_ENABLED === 'true',
    merchantName: (env.NEXT_PUBLIC_MERCHANT_NAME || 'AS Events').trim(),
    appBaseUrl: (env.APP_BASE_URL || 'http://localhost:3000').trim().replace(/\/+$/, ''),
  }
}

/**
 * Validates that Razorpay credentials are present and strictly match the configured mode.
 * Prevents accidentally mixing Test Mode and Live Mode keys.
 */
export function validateRazorpayConfig(config: RazorpayRuntimeConfig): ConfigValidationResult {
  const errors: string[] = []

  if (!config.keyId) {
    errors.push('RAZORPAY_KEY_ID is not configured.')
  } else if (config.mode === 'test' && !config.keyId.startsWith('rzp_test_')) {
    errors.push('RAZORPAY_MODE is "test" but RAZORPAY_KEY_ID does not start with "rzp_test_".')
  } else if (config.mode === 'live' && !config.keyId.startsWith('rzp_live_')) {
    errors.push('RAZORPAY_MODE is "live" but RAZORPAY_KEY_ID does not start with "rzp_live_".')
  }

  if (!config.keySecret) {
    errors.push('RAZORPAY_KEY_SECRET is not configured.')
  }

  if (config.minAmountInr < 1) {
    errors.push('PAYMENT_MIN_AMOUNT_INR must be at least 1.')
  }

  if (config.maxAmountInr < config.minAmountInr) {
    errors.push('PAYMENT_MAX_AMOUNT_INR must be greater than or equal to PAYMENT_MIN_AMOUNT_INR.')
  }

  return {
    valid: errors.length === 0,
    errors,
  }
}

/**
 * Checks whether initiating a NEW payment order is permitted under the current kill switch.
 * Note: Verification, status reconciliation, and webhooks remain active even when initiation is disabled.
 */
export function isNewPaymentInitiationAllowed(config: RazorpayRuntimeConfig): {
  allowed: boolean
  reason?: string
} {
  if (config.mode === 'live' && !config.livePaymentsEnabled) {
    return {
      allowed: false,
      reason: 'Live payments are currently disabled by administrator kill switch (LIVE_PAYMENTS_ENABLED=false).',
    }
  }
  return { allowed: true }
}

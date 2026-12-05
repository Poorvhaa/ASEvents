import { z } from 'zod'
import { sanitizeEmail, sanitizePhone, sanitizeString } from '../api-security'

const AMOUNT_REGEX = /^\d+(\.\d{1,2})?$/

/**
 * Converts an INR amount (string or number) into integer paise without floating-point rounding errors.
 * Rejects zero, negative values, >2 decimal places, NaN, and Infinity.
 */
export function parseInrToPaise(
  rawAmount: string | number,
  minAmountInr: number,
  maxAmountInr: number
): { ok: true; paise: number; inrFormatted: string } | { ok: false; error: string } {
  const normalized =
    typeof rawAmount === 'number'
      ? Number.isFinite(rawAmount)
        ? rawAmount.toString()
        : ''
      : typeof rawAmount === 'string'
        ? rawAmount.trim()
        : ''

  if (!normalized || !AMOUNT_REGEX.test(normalized)) {
    return {
      ok: false,
      error: 'Enter a valid positive amount with at most 2 decimal places.',
    }
  }

  const [wholePart, fracPart = ''] = normalized.split('.')
  const whole = Number.parseInt(wholePart, 10)
  const frac = Number.parseInt(fracPart.padEnd(2, '0'), 10)
  const paise = whole * 100 + frac

  const minPaise = Math.round(minAmountInr * 100)
  const maxPaise = Math.round(maxAmountInr * 100)

  if (!Number.isSafeInteger(paise) || paise <= 0) {
    return { ok: false, error: 'Payment amount must be greater than ₹0.' }
  }

  if (paise < minPaise) {
    return {
      ok: false,
      error: `Minimum payment amount is ₹${minAmountInr}.`,
    }
  }

  if (paise > maxPaise) {
    return {
      ok: false,
      error: `Maximum allowed payment amount is ₹${maxAmountInr}.`,
    }
  }

  return {
    ok: true,
    paise,
    inrFormatted: (paise / 100).toFixed(2),
  }
}

export const createOrderInputSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(120, 'Full name must be at most 120 characters.'),
  email: z
    .string()
    .trim()
    .email('Enter a valid email address.')
    .max(254, 'Email address is too long.'),
  mobile: z
    .string()
    .trim()
    .refine(
      (val) => {
        const digits = val.replace(/\D/g, '')
        return digits.length >= 10 && digits.length <= 15
      },
      { message: 'Enter a valid 10 to 15 digit mobile number.' }
    ),
  amountInr: z.union([z.string(), z.number()]),
  purpose: z
    .string()
    .trim()
    .min(3, 'Payment purpose must be at least 3 characters.')
    .max(200, 'Payment purpose must be at most 200 characters.'),
  notes: z.string().trim().max(500, 'Notes must be at most 500 characters.').optional().default(''),
  acknowledged: z.literal(true, {
    errorMap: () => ({
      message: 'You must acknowledge the payment notice before proceeding.',
    }),
  }),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, 'Invalid idempotency key.')
    .max(128, 'Idempotency key is too long.')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid idempotency key format.')
    .optional(),
})

export const verifyPaymentInputSchema = z.object({
  reference: z.string().trim().min(6).max(64),
  razorpay_order_id: z.string().trim().min(6).max(100),
  razorpay_payment_id: z.string().trim().min(6).max(100),
  razorpay_signature: z.string().trim().min(16).max(256),
})

export function sanitizeCustomerInput(data: z.infer<typeof createOrderInputSchema>) {
  return {
    fullName: sanitizeString(data.fullName, 120),
    email: sanitizeEmail(data.email),
    mobile: sanitizePhone(data.mobile),
    purpose: sanitizeString(data.purpose, 200),
    notes: sanitizeString(data.notes || '', 500),
  }
}

/**
 * Redacts PII for safe server logging.
 */
export function redactPiiForLog(input: {
  email?: string
  mobile?: string
  name?: string
}) {
  const maskEmail = (e?: string) => {
    if (!e || !e.includes('@')) return '***'
    const [local, domain] = e.split('@')
    return `${local.slice(0, 2)}***@${domain}`
  }
  const maskPhone = (p?: string) => {
    if (!p) return '***'
    const digits = p.replace(/\D/g, '')
    return digits.length >= 4 ? `******${digits.slice(-4)}` : '***'
  }
  return {
    name: input.name ? `${input.name.slice(0, 2)}***` : undefined,
    email: input.email ? maskEmail(input.email) : undefined,
    mobile: input.mobile ? maskPhone(input.mobile) : undefined,
  }
}

import crypto from 'node:crypto'
import type { NextRequest } from 'next/server'
import { verifyAdminRequest } from '../api-security'
import { computeHmacSha256Hex, constantTimeHexEquals } from './crypto'

export interface InviteTokenPayload {
  jti: string
  purpose: 'payment_demo'
  label?: string
  iat: number
  exp: number
}

export interface PaymentAuthResult {
  authorized: boolean
  method?: 'admin_session' | 'invite_token'
  label?: string
  expiresAt?: string
}

function getInviteSecret(env: NodeJS.ProcessEnv = process.env): string {
  return (
    env.PAYMENT_INVITE_SECRET ||
    env.ADMIN_SESSION_SECRET ||
    env.ADMIN_PASSWORD ||
    ''
  ).trim()
}

export function createInviteToken(
  options: { expiresInMinutes?: number; label?: string } = {},
  env: NodeJS.ProcessEnv = process.env
): { token: string; expiresAt: string } {
  const secret = getInviteSecret(env)
  if (!secret) {
    throw new Error('Invite secret is not configured (set PAYMENT_INVITE_SECRET or ADMIN_SESSION_SECRET).')
  }

  const expiresInMinutes = Math.min(Math.max(options.expiresInMinutes ?? 60, 5), 60 * 24 * 7)
  const now = Date.now()
  const exp = now + expiresInMinutes * 60_000

  const payload: InviteTokenPayload = {
    jti: crypto.randomBytes(8).toString('hex'),
    purpose: 'payment_demo',
    label: options.label?.trim().slice(0, 80) || undefined,
    iat: now,
    exp,
  }

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const signature = computeHmacSha256Hex(encodedPayload, secret)

  return {
    token: `${encodedPayload}.${signature}`,
    expiresAt: new Date(exp).toISOString(),
  }
}

export function verifyInviteToken(
  token: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): { valid: boolean; payload?: InviteTokenPayload } {
  if (!token || typeof token !== 'string') return { valid: false }
  const secret = getInviteSecret(env)
  if (!secret) return { valid: false }

  const parts = token.trim().split('.')
  if (parts.length !== 2) return { valid: false }

  const [encodedPayload, providedSig] = parts
  if (!encodedPayload || !providedSig) return { valid: false }

  const expectedSig = computeHmacSha256Hex(encodedPayload, secret)
  if (!constantTimeHexEquals(expectedSig, providedSig)) {
    return { valid: false }
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as InviteTokenPayload

    if (
      decoded.purpose !== 'payment_demo' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return { valid: false }
    }

    return { valid: true, payload: decoded }
  } catch {
    return { valid: false }
  }
}

export function authorizePaymentRequest(
  request: NextRequest,
  env: NodeJS.ProcessEnv = process.env
): PaymentAuthResult {
  if (verifyAdminRequest(request)) {
    return { authorized: true, method: 'admin_session', label: 'Administrator' }
  }

  const inviteCandidate =
    request.headers.get('x-payment-invite') ||
    request.nextUrl.searchParams.get('invite') ||
    request.cookies.get('payment_invite')?.value

  const verified = verifyInviteToken(inviteCandidate, env)
  if (verified.valid && verified.payload) {
    return {
      authorized: true,
      method: 'invite_token',
      label: verified.payload.label || 'Authorized Demo Guest',
      expiresAt: new Date(verified.payload.exp).toISOString(),
    }
  }

  return { authorized: false }
}

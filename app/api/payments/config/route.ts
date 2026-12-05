import { NextRequest, NextResponse } from 'next/server'
import { authorizePaymentRequest } from '@/lib/payments/auth'
import {
  getRazorpayConfig,
  isNewPaymentInitiationAllowed,
  validateRazorpayConfig,
} from '@/lib/payments/config'

export async function GET(request: NextRequest) {
  const config = getRazorpayConfig()
  const authResult = authorizePaymentRequest(request)
  const validation = validateRazorpayConfig(config)
  const initiation = isNewPaymentInitiationAllowed(config)

  const response = NextResponse.json({
    authorized: authResult.authorized,
    authMethod: authResult.method ?? null,
    authLabel: authResult.label ?? null,
    authExpiresAt: authResult.expiresAt ?? null,
    mode: config.mode,
    livePaymentsEnabled: config.livePaymentsEnabled,
    canInitiateNewPayment: validation.valid && initiation.allowed,
    initiationBlockedReason: !validation.valid
      ? 'Payment gateway credentials are not fully configured on the server.'
      : initiation.reason ?? null,
    minAmountInr: config.minAmountInr,
    maxAmountInr: config.maxAmountInr,
    defaultAmountInr: Math.min(Math.max(10, config.minAmountInr), config.maxAmountInr),
    merchantName: config.merchantName,
  })

  // If authorized via ?invite= query param, persist in an HttpOnly cookie for API calls
  const queryInvite = request.nextUrl.searchParams.get('invite')
  if (queryInvite && authResult.authorized && authResult.method === 'invite_token') {
    response.cookies.set('payment_invite', queryInvite, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24,
    })
  }

  return response
}

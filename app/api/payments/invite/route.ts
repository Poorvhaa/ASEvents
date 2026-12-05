import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { checkRateLimit, sanitizeString, verifyAdminRequest } from '@/lib/api-security'
import { createInviteToken } from '@/lib/payments/auth'
import { getRazorpayConfig } from '@/lib/payments/config'

const inviteSchema = z.object({
  expiresInMinutes: z.number().int().min(5).max(10080).optional().default(60),
  label: z.string().trim().max(80).optional(),
})

export async function POST(request: NextRequest) {
  const rateLimited = checkRateLimit(request, 'payments-invite', 20)
  if (rateLimited) return rateLimited

  if (!verifyAdminRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const parsed = inviteSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid invite parameters.' },
        { status: 400 }
      )
    }

    const { token, expiresAt } = createInviteToken({
      expiresInMinutes: parsed.data.expiresInMinutes,
      label: parsed.data.label ? sanitizeString(parsed.data.label, 80) : undefined,
    })

    const config = getRazorpayConfig()
    const inviteUrl = `${config.appBaseUrl}/payment-demo?invite=${encodeURIComponent(token)}`

    return NextResponse.json({
      token,
      inviteUrl,
      expiresAt,
    })
  } catch (error) {
    console.error('[Payments Invite] Error:', error instanceof Error ? error.message : 'Unknown')
    return NextResponse.json({ error: 'Failed to generate invitation token.' }, { status: 500 })
  }
}

import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit } from '@/lib/api-security'

function constantTimeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest()
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

export async function POST(request: NextRequest) {
  const rateLimited = checkRateLimit(request, 'admin-login', 10)
  if (rateLimited) return rateLimited

  try {
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''

    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase()
    const adminPassword = process.env.ADMIN_PASSWORD

    if (!adminPassword || !adminEmail) {
      return NextResponse.json(
        { error: 'Admin login is not configured. Set ADMIN_EMAIL and ADMIN_PASSWORD.' },
        { status: 503 }
      )
    }

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required.' },
        { status: 400 }
      )
    }

    const emailMatches = constantTimeEquals(email, adminEmail)
    const passwordMatches = constantTimeEquals(password, adminPassword)

    if (!emailMatches || !passwordMatches) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 })
    }

    const secret = process.env.ADMIN_SESSION_SECRET || adminPassword
    const response = NextResponse.json({ success: true })
    response.cookies.set('admin_session', secret, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    })
    return response
  } catch {
    return NextResponse.json({ error: 'Login failed' }, { status: 500 })
  }
}

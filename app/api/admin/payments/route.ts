import { NextRequest, NextResponse } from 'next/server'
import { verifyAdminRequest } from '@/lib/api-security'
import {
  listPaymentTransactionsForAdmin,
  sanitizeTransactionForClient,
} from '@/lib/payments/repository'

export async function GET(request: NextRequest) {
  if (!verifyAdminRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const { searchParams } = new URL(request.url)
    const status = searchParams.get('status') || undefined
    const environment = searchParams.get('environment') || undefined
    const reference = searchParams.get('reference') || undefined
    const fromDate = searchParams.get('fromDate') || undefined
    const toDate = searchParams.get('toDate') || undefined

    const rows = await listPaymentTransactionsForAdmin({
      status,
      environment,
      reference,
      fromDate,
      toDate,
      limit: 100,
    })

    const capturedRows = rows.filter(
      (r) =>
        r.payment_status === 'captured' ||
        r.payment_status === 'partially_refunded' ||
        r.payment_status === 'refunded'
    )
    const pendingRows = rows.filter(
      (r) =>
        r.payment_status === 'created' ||
        r.payment_status === 'pending' ||
        r.payment_status === 'authorized'
    )
    const failedRows = rows.filter(
      (r) => r.payment_status === 'failed' || r.payment_status === 'cancelled'
    )

    const totalCapturedPaise = capturedRows.reduce((sum, r) => sum + r.amount_paise, 0)
    const totalRefundedPaise = rows.reduce(
      (sum, r) => sum + (r.refund_amount_paise || 0),
      0
    )

    return NextResponse.json({
      stats: {
        totalCapturedCount: capturedRows.length,
        totalCapturedInr: (totalCapturedPaise / 100).toFixed(2),
        pendingCount: pendingRows.length,
        failedCount: failedRows.length,
        totalRefundedInr: (totalRefundedPaise / 100).toFixed(2),
      },
      transactions: rows.map(sanitizeTransactionForClient),
    })
  } catch (error) {
    console.error(
      '[Admin Payments API] Error:',
      error instanceof Error ? error.message : 'Unknown error'
    )
    return NextResponse.json(
      { error: 'Failed to load payment transactions.' },
      { status: 500 }
    )
  }
}

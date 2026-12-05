'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import type { SanitizedPaymentTransaction } from '@/lib/payments/types'

interface PaymentStats {
  totalCapturedCount: number
  totalCapturedInr: string
  pendingCount: number
  failedCount: number
  totalRefundedInr: string
}

export function PaymentMonitoringSection() {
  const [stats, setStats] = useState<PaymentStats | null>(null)
  const [transactions, setTransactions] = useState<SanitizedPaymentTransaction[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Filters
  const [statusFilter, setStatusFilter] = useState('')
  const [envFilter, setEnvFilter] = useState('')
  const [referenceFilter, setReferenceFilter] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')

  // Invite token generator
  const [inviteLabel, setInviteLabel] = useState('')
  const [inviteUrl, setInviteUrl] = useState<string | null>(null)
  const [inviteExpiresAt, setInviteExpiresAt] = useState<string | null>(null)
  const [generatingInvite, setGeneratingInvite] = useState(false)

  const loadPayments = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (statusFilter) params.set('status', statusFilter)
      if (envFilter) params.set('environment', envFilter)
      if (referenceFilter.trim()) params.set('reference', referenceFilter.trim())
      if (fromDate) params.set('fromDate', new Date(fromDate).toISOString())
      if (toDate) params.set('toDate', new Date(`${toDate}T23:59:59.999Z`).toISOString())

      const res = await fetch(`/api/admin/payments?${params}`, { credentials: 'include' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || 'Failed to load payment transactions.')
      }
      const data = await res.json()
      setStats(data.stats)
      setTransactions(data.transactions || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payment data.')
    } finally {
      setLoading(false)
    }
  }, [envFilter, fromDate, referenceFilter, statusFilter, toDate])

  useEffect(() => {
    loadPayments()
  }, [loadPayments])

  const handleGenerateInvite = async () => {
    setGeneratingInvite(true)
    try {
      const res = await fetch('/api/payments/invite', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expiresInMinutes: 60,
          label: inviteLabel.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (res.ok) {
        setInviteUrl(data.inviteUrl)
        setInviteExpiresAt(data.expiresAt)
      }
    } finally {
      setGeneratingInvite(false)
    }
  }

  return (
    <section className="mt-10 pt-8 border-t border-border">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-xl font-bold text-foreground">Razorpay Payment Monitoring</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Track captured, pending, failed, and refunded transactions across Test & Live modes.
          </p>
        </div>
        <Link
          href="/payment-demo"
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90"
        >
          Open Payment Demo →
        </Link>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        {[
          { label: 'Captured Payments', value: stats?.totalCapturedCount ?? 0 },
          { label: 'Captured Amount', value: `₹${stats?.totalCapturedInr ?? '0.00'}` },
          { label: 'Pending Payments', value: stats?.pendingCount ?? 0 },
          { label: 'Failed / Cancelled', value: stats?.failedCount ?? 0 },
          { label: 'Refunded Amount', value: `₹${stats?.totalRefundedInr ?? '0.00'}` },
        ].map((card) => (
          <div key={card.label} className="bg-card p-4 rounded-lg border border-border">
            <p className="text-xs text-muted-foreground">{card.label}</p>
            <p className="text-xl font-bold text-foreground mt-1">{card.value}</p>
          </div>
        ))}
      </div>

      {/* Expiring Demo Invite Link Generator */}
      <div className="bg-card p-4 rounded-lg border border-border mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold">Generate 1-Hour Demo Invite Link:</span>
          <input
            type="text"
            placeholder="Guest label (optional)"
            value={inviteLabel}
            onChange={(e) => setInviteLabel(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-border text-sm bg-background"
          />
          <button
            type="button"
            disabled={generatingInvite}
            onClick={handleGenerateInvite}
            className="px-4 py-1.5 rounded-lg bg-foreground text-background text-sm font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {generatingInvite ? 'Generating...' : 'Create Invite Link'}
          </button>
        </div>
        {inviteUrl && (
          <div className="mt-3 p-3 rounded-lg bg-muted/50 text-xs space-y-1">
            <p className="font-mono break-all select-all">{inviteUrl}</p>
            {inviteExpiresAt && (
              <p className="text-muted-foreground">
                Expires at: {new Date(inviteExpiresAt).toLocaleString('en-IN')}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-4">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-border text-sm bg-background"
        >
          <option value="">All Statuses</option>
          {[
            'created',
            'pending',
            'authorized',
            'captured',
            'failed',
            'cancelled',
            'partially_refunded',
            'refunded',
          ].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={envFilter}
          onChange={(e) => setEnvFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-border text-sm bg-background"
        >
          <option value="">All Environments</option>
          <option value="test">Test Mode</option>
          <option value="live">Live Mode</option>
        </select>

        <input
          type="text"
          placeholder="Search reference (ASE-PAY-...)"
          value={referenceFilter}
          onChange={(e) => setReferenceFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-border text-sm bg-background"
        />

        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          aria-label="From date"
          className="px-3 py-2 rounded-lg border border-border text-sm bg-background"
        />

        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          aria-label="To date"
          className="px-3 py-2 rounded-lg border border-border text-sm bg-background"
        />
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-sm">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50">
            <tr>
              <th className="text-left p-3">Reference</th>
              <th className="text-left p-3">Customer</th>
              <th className="text-left p-3">Amount</th>
              <th className="text-left p-3 hidden sm:table-cell">Env</th>
              <th className="text-left p-3">Status</th>
              <th className="text-left p-3 hidden md:table-cell">Payment ID</th>
              <th className="text-left p-3 hidden lg:table-cell">Date</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-muted-foreground">
                  Loading payment transactions...
                </td>
              </tr>
            ) : transactions.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-6 text-center text-muted-foreground">
                  No payment transactions found
                </td>
              </tr>
            ) : (
              transactions.map((tx) => (
                <tr key={tx.reference} className="border-t border-border">
                  <td className="p-3 font-mono text-xs">{tx.reference}</td>
                  <td className="p-3">{tx.customerName}</td>
                  <td className="p-3 font-semibold">₹{tx.amountInr}</td>
                  <td className="p-3 hidden sm:table-cell uppercase text-xs">
                    {tx.environment}
                  </td>
                  <td className="p-3 uppercase text-xs font-medium">{tx.paymentStatus}</td>
                  <td className="p-3 hidden md:table-cell font-mono text-xs">
                    {tx.paymentId || '—'}
                  </td>
                  <td className="p-3 hidden lg:table-cell text-muted-foreground">
                    {new Date(tx.createdAt).toLocaleString('en-IN', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

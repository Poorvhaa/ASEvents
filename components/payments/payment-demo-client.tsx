'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Home,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { downloadPaymentReceiptPdf } from '@/lib/payments/receipt-pdf'
import type { SanitizedPaymentTransaction } from '@/lib/payments/types'

interface PaymentConfigResponse {
  authorized: boolean
  authMethod: 'admin_session' | 'invite_token' | null
  authLabel: string | null
  authExpiresAt: string | null
  mode: 'test' | 'live'
  livePaymentsEnabled: boolean
  canInitiateNewPayment: boolean
  initiationBlockedReason: string | null
  minAmountInr: number
  maxAmountInr: number
  defaultAmountInr: number
  merchantName: string
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void
      on: (event: string, cb: (response: unknown) => void) => void
    }
  }
}

type UiPhase =
  | 'form'
  | 'initiating'
  | 'verifying'
  | 'success'
  | 'processing'
  | 'failed'

const SUGGESTED_AMOUNTS = [10, 50, 100]

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false)
  if (window.Razorpay) return Promise.resolve(true)

  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    )
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)))
      existing.addEventListener('error', () => resolve(false))
      return
    }

    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.async = true
    script.onload = () => resolve(Boolean(window.Razorpay))
    script.onerror = () => resolve(false)
    document.body.appendChild(script)
  })
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `idem_${crypto.randomUUID().replace(/-/g, '')}`
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`
}

export function PaymentDemoClient() {
  const searchParams = useSearchParams()
  const inviteParam = searchParams.get('invite') || ''

  const [config, setConfig] = useState<PaymentConfigResponse | null>(null)
  const [loadingConfig, setLoadingConfig] = useState(true)
  const [configError, setConfigError] = useState<string | null>(null)

  // Form fields
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [mobile, setMobile] = useState('')
  const [selectedPreset, setSelectedPreset] = useState<number | 'custom'>(10)
  const [amountInput, setAmountInput] = useState('10')
  const [purpose, setPurpose] = useState('AS Events Live Payment Gateway Demonstration')
  const [notes, setNotes] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)

  // Validation & transaction state
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const [actionError, setActionError] = useState<string | null>(null)
  const [phase, setPhase] = useState<UiPhase>('form')
  const [activeReference, setActiveReference] = useState<string | null>(null)
  const [transaction, setTransaction] = useState<SanitizedPaymentTransaction | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey())
  const [reconciling, setReconciling] = useState(false)

  const authHeaders = useMemo(() => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (inviteParam) headers['x-payment-invite'] = inviteParam
    return headers
  }, [inviteParam])

  useEffect(() => {
    let active = true
    async function fetchConfig() {
      setLoadingConfig(true)
      setConfigError(null)
      try {
        const qs = inviteParam ? `?invite=${encodeURIComponent(inviteParam)}` : ''
        const res = await fetch(`/api/payments/config${qs}`, {
          credentials: 'include',
          cache: 'no-store',
        })
        if (!res.ok) throw new Error('Failed to load payment gateway configuration.')
        const data = (await res.json()) as PaymentConfigResponse
        if (!active) return
        setConfig(data)
        setAmountInput(String(data.defaultAmountInr))
        if (SUGGESTED_AMOUNTS.includes(data.defaultAmountInr)) {
          setSelectedPreset(data.defaultAmountInr)
        } else {
          setSelectedPreset('custom')
        }
      } catch (err) {
        if (!active) return
        setConfigError(err instanceof Error ? err.message : 'Unable to load payment page.')
      } finally {
        if (active) setLoadingConfig(false)
      }
    }
    fetchConfig()
    return () => {
      active = false
    }
  }, [inviteParam])

  const validateForm = useCallback((): boolean => {
    const errors: Record<string, string> = {}
    if (fullName.trim().length < 2) {
      errors.fullName = 'Please enter your full name (at least 2 characters).'
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Please enter a valid email address.'
    }
    const digits = mobile.replace(/\D/g, '')
    if (digits.length < 10 || digits.length > 15) {
      errors.mobile = 'Please enter a valid 10 to 15 digit mobile number.'
    }

    const amountTrimmed = amountInput.trim()
    const min = config?.minAmountInr ?? 1
    const max = config?.maxAmountInr ?? 1000
    if (!/^\d+(\.\d{1,2})?$/.test(amountTrimmed)) {
      errors.amount = 'Enter a valid positive amount (up to 2 decimal places).'
    } else {
      const numeric = Number(amountTrimmed)
      if (!Number.isFinite(numeric) || numeric <= 0) {
        errors.amount = 'Amount must be greater than ₹0.'
      } else if (numeric < min || numeric > max) {
        errors.amount = `Amount must be between ₹${min} and ₹${max}.`
      }
    }

    if (purpose.trim().length < 3) {
      errors.purpose = 'Please specify the payment purpose (at least 3 characters).'
    }

    if (!acknowledged) {
      errors.acknowledged = 'Please confirm the payment acknowledgement checkbox before continuing.'
    }

    setFormErrors(errors)
    return Object.keys(errors).length === 0
  }, [acknowledged, amountInput, config, email, fullName, mobile, purpose])

  const reconcileTransaction = useCallback(
    async (ref: string) => {
      setReconciling(true)
      setActionError(null)
      try {
        const res = await fetch(`/api/payments/status/${encodeURIComponent(ref)}`, {
          credentials: 'include',
          headers: inviteParam ? { 'x-payment-invite': inviteParam } : undefined,
        })
        const data = await res.json()
        if (!res.ok) {
          throw new Error(data.error || 'Could not retrieve transaction status.')
        }
        const tx = data.transaction as SanitizedPaymentTransaction
        setTransaction(tx)
        if (tx.paymentStatus === 'captured') {
          setPhase('success')
        } else if (tx.paymentStatus === 'authorized' || tx.paymentStatus === 'pending') {
          setPhase('processing')
        } else if (tx.paymentStatus === 'failed' || tx.paymentStatus === 'cancelled') {
          setPhase('failed')
        }
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Status check failed.')
      } finally {
        setReconciling(false)
      }
    },
    [inviteParam]
  )

  const handlePayNow = async (e: React.FormEvent) => {
    e.preventDefault()
    setActionError(null)
    if (!config?.canInitiateNewPayment) {
      setActionError(config?.initiationBlockedReason || 'Payments are currently unavailable.')
      return
    }
    if (!validateForm()) return

    setPhase('initiating')

    try {
      const scriptLoaded = await loadRazorpayCheckoutScript()
      if (!scriptLoaded || !window.Razorpay) {
        throw new Error('Failed to load Razorpay Checkout SDK. Check your network connection.')
      }

      const orderRes = await fetch('/api/payments/create-order', {
        method: 'POST',
        credentials: 'include',
        headers: authHeaders,
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          mobile: mobile.trim(),
          amountInr: amountInput.trim(),
          purpose: purpose.trim(),
          notes: notes.trim(),
          acknowledged,
          idempotencyKey,
        }),
      })

      const orderData = await orderRes.json()
      if (!orderRes.ok) {
        throw new Error(orderData.error || 'Unable to create payment order.')
      }

      const reference = orderData.reference as string
      setActiveReference(reference)

      const razorpayOptions = {
        key: orderData.keyId,
        amount: orderData.amountPaise,
        currency: orderData.currency,
        name: orderData.merchantName || 'AS Events',
        description: purpose.trim().slice(0, 120),
        order_id: orderData.orderId,
        prefill: {
          name: fullName.trim(),
          email: email.trim(),
          contact: mobile.trim(),
        },
        notes: {
          public_reference: reference,
          payment_purpose: purpose.trim(),
        },
        theme: {
          color: '#0B1325',
        },
        modal: {
          ondismiss: async () => {
            // Reconcile or mark cancelled without overriding a captured payment
            try {
              const cancelRes = await fetch('/api/payments/cancel', {
                method: 'POST',
                credentials: 'include',
                headers: authHeaders,
                body: JSON.stringify({
                  reference,
                  reason: 'Checkout window closed before completion.',
                }),
              })
              const cancelData = await cancelRes.json()
              if (cancelRes.ok && cancelData.transaction) {
                const tx = cancelData.transaction as SanitizedPaymentTransaction
                setTransaction(tx)
                if (tx.paymentStatus === 'captured') {
                  setPhase('success')
                  return
                }
                if (tx.paymentStatus === 'authorized' || tx.paymentStatus === 'pending') {
                  setPhase('processing')
                  return
                }
              }
            } catch {
              // Fall back to failed/cancelled view with reconciliation option
            }
            setActionError('Checkout was closed before payment completion.')
            setPhase('failed')
          },
        },
        handler: async (response: {
          razorpay_order_id: string
          razorpay_payment_id: string
          razorpay_signature: string
        }) => {
          setPhase('verifying')
          setActionError(null)
          try {
            const verifyRes = await fetch('/api/payments/verify', {
              method: 'POST',
              credentials: 'include',
              headers: authHeaders,
              body: JSON.stringify({
                reference,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            })
            const verifyData = await verifyRes.json()
            if (!verifyRes.ok) {
              throw new Error(verifyData.error || 'Payment verification failed.')
            }

            const tx = verifyData.transaction as SanitizedPaymentTransaction
            setTransaction(tx)
            if (tx.paymentStatus === 'captured') {
              setPhase('success')
            } else if (tx.paymentStatus === 'authorized' || tx.paymentStatus === 'pending') {
              setPhase('processing')
            } else {
              setActionError(tx.failureReason || 'Payment was not captured.')
              setPhase('failed')
            }
          } catch (err) {
            setActionError(
              err instanceof Error ? err.message : 'Unable to verify payment signature.'
            )
            setPhase('failed')
          }
        },
      }

      const rzp = new window.Razorpay(razorpayOptions)
      rzp.on('payment.failed', (failureResp: unknown) => {
        const errObj = (failureResp as { error?: { description?: string } })?.error
        setActionError(errObj?.description || 'Payment was declined by the bank or gateway.')
        setPhase('failed')
      })
      rzp.open()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Payment initiation failed.')
      setPhase('form')
    }
  }

  const handleResetForNewPayment = () => {
    setTransaction(null)
    setActiveReference(null)
    setActionError(null)
    setAcknowledged(false)
    setIdempotencyKey(generateIdempotencyKey())
    setPhase('form')
  }

  if (loadingConfig) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center bg-[#FAF8F5] px-4">
        <div className="flex items-center gap-3 text-[#0B1325]">
          <RefreshCw className="w-5 h-5 animate-spin text-[#C5A880]" />
          <span className="text-sm font-medium">Loading secure payment gateway...</span>
        </div>
      </div>
    )
  }

  if (configError || !config) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center bg-[#FAF8F5] px-4">
        <div className="max-w-md w-full bg-white border border-[#EADBC8] rounded-2xl p-6 text-center shadow-sm">
          <AlertTriangle className="w-10 h-10 text-red-500 mx-auto mb-3" />
          <h2 className="text-xl font-serif font-semibold text-[#0B1325] mb-2">
            Gateway Unavailable
          </h2>
          <p className="text-sm text-slate-600 mb-5">{configError || 'Configuration error.'}</p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B1325] text-white text-sm font-medium hover:bg-[#1A284C]"
          >
            <Home className="w-4 h-4" />
            Return to Home
          </Link>
        </div>
      </div>
    )
  }

  if (!config.authorized) {
    return (
      <section className="min-h-[75vh] bg-[#FAF8F5] py-16 px-4 flex items-center justify-center">
        <div className="max-w-lg w-full bg-white border border-[#EADBC8] rounded-2xl p-8 shadow-sm text-center">
          <div className="w-14 h-14 rounded-full bg-[#0B1325]/5 flex items-center justify-center mx-auto mb-5">
            <Lock className="w-7 h-7 text-[#0B1325]" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-serif font-bold text-[#0B1325] mb-3">
            Secure Payment Gateway Demo
          </h1>
          <p className="text-sm text-slate-600 mb-6 leading-relaxed">
            Access to the AS Events Razorpay payment demonstration is restricted to authorized
            administrators or guests with an expiring invitation token.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href="/sign-in?redirect=/payment-demo"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#0B1325] text-white text-sm font-semibold hover:bg-[#1A284C] transition-colors"
            >
              <ShieldCheck className="w-4 h-4 text-[#C5A880]" />
              Administrator Sign In
            </Link>
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl border border-[#EADBC8] text-[#0B1325] text-sm font-medium hover:bg-[#FAF8F5] transition-colors"
            >
              Return to Home
            </Link>
          </div>
        </div>
      </section>
    )
  }

  const isLiveMode = config.mode === 'live'

  return (
    <section className="min-h-screen bg-[#FAF8F5] pt-28 pb-20 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0B1325] text-[#C5A880] text-xs font-semibold tracking-wide uppercase mb-4">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{config.merchantName} • Razorpay Secured</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-serif font-bold text-[#0B1325] mb-2">
            Secure Payment Gateway Demo
          </h1>
          <p className="text-slate-600 text-sm sm:text-base">
            Experience secure online payments powered by Razorpay.
          </p>
        </div>

        {/* Environment Banner */}
        <div
          role="status"
          className={`mb-6 rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-sm font-medium ${
            isLiveMode
              ? 'bg-amber-50 border-amber-300 text-amber-900'
              : 'bg-sky-50 border-sky-200 text-sky-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {isLiveMode
                ? 'Live Payment — Real money will be deducted.'
                : 'Test Mode — No real money will be charged.'}
            </span>
          </div>
          <span className="text-xs px-2.5 py-0.5 rounded-full bg-white/80 border border-current/20 uppercase tracking-wider">
            {config.mode}
          </span>
        </div>

        {/* Kill switch notice */}
        {!config.canInitiateNewPayment && phase === 'form' && (
          <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <strong>New Payment Initiation Paused:</strong>{' '}
            {config.initiationBlockedReason || 'Live payments are currently disabled.'}
          </div>
        )}

        {/* Success View */}
        {phase === 'success' && transaction && (
          <div className="bg-white border border-[#EADBC8] rounded-2xl p-6 sm:p-8 shadow-sm">
            <div className="text-center mb-6">
              <div className="w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-9 h-9 text-emerald-600" />
              </div>
              <h2 className="text-2xl font-serif font-bold text-[#0B1325]">
                Payment Successful
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Your payment has been received successfully.
              </p>
            </div>

            <div className="bg-[#FAF8F5] border border-[#EADBC8] rounded-xl p-5 mb-6">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-slate-500 text-xs uppercase">Customer Name</dt>
                  <dd className="font-semibold text-[#0B1325] mt-0.5">
                    {transaction.customerName}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs uppercase">Amount Paid</dt>
                  <dd className="font-semibold text-[#0B1325] mt-0.5">
                    ₹{transaction.amountInr} ({transaction.currency})
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs uppercase">Razorpay Payment ID</dt>
                  <dd className="font-mono text-xs text-[#0B1325] mt-0.5 break-all">
                    {transaction.paymentId || 'N/A'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs uppercase">Razorpay Order ID</dt>
                  <dd className="font-mono text-xs text-[#0B1325] mt-0.5 break-all">
                    {transaction.orderId || 'N/A'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs uppercase">Internal Reference</dt>
                  <dd className="font-mono text-xs text-[#0B1325] mt-0.5">
                    {transaction.reference}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs uppercase">Payment Method</dt>
                  <dd className="font-medium text-[#0B1325] mt-0.5 uppercase">
                    {transaction.paymentMethod || 'Razorpay'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs uppercase">Transaction Date & Time</dt>
                  <dd className="text-[#0B1325] mt-0.5">
                    {new Date(transaction.capturedAt || transaction.createdAt).toLocaleString(
                      'en-IN',
                      { dateStyle: 'medium', timeStyle: 'short' }
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500 text-xs uppercase">Verified Status</dt>
                  <dd className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 mt-0.5 uppercase">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {transaction.paymentStatus} ({transaction.verificationStatus})
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-slate-500 text-xs uppercase">Payment Purpose</dt>
                  <dd className="text-[#0B1325] mt-0.5">{transaction.paymentPurpose}</dd>
                </div>
              </dl>
            </div>

            <p className="text-xs text-slate-500 mb-6 text-center">
              Note: This acknowledgement confirms payment capture with Razorpay. Bank settlement
              follows the merchant account settlement schedule. Refunds, if needed, are initiated
              from the Razorpay Dashboard and subject to gateway timelines.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button
                type="button"
                onClick={() => downloadPaymentReceiptPdf(transaction, config.merchantName)}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0B1325] text-white text-sm font-semibold hover:bg-[#1A284C] transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 text-[#C5A880]" />
                Download Payment Receipt
              </button>
              <button
                type="button"
                onClick={handleResetForNewPayment}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#EADBC8] text-[#0B1325] text-sm font-semibold hover:bg-[#FAF8F5] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Make Another Payment
              </button>
              <Link
                href="/"
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#EADBC8] text-[#0B1325] text-sm font-medium hover:bg-[#FAF8F5] transition-colors"
              >
                <Home className="w-4 h-4" />
                Return to Home
              </Link>
            </div>
          </div>
        )}

        {/* Processing / Authorized-not-captured View */}
        {phase === 'processing' && (
          <div className="bg-white border border-[#EADBC8] rounded-2xl p-6 sm:p-8 shadow-sm text-center">
            <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center mx-auto mb-4">
              <Clock className="w-8 h-8 text-amber-600" />
            </div>
            <h2 className="text-2xl font-serif font-bold text-[#0B1325] mb-2">
              Payment Processing
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto mb-6">
              Your payment is authorized or pending final capture confirmation from Razorpay. Do
              not initiate a duplicate payment yet. Check the latest status below.
            </p>
            {activeReference && (
              <p className="text-xs font-mono text-slate-500 mb-6">
                Reference: {activeReference}
              </p>
            )}
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              {activeReference && (
                <button
                  type="button"
                  disabled={reconciling}
                  onClick={() => reconcileTransaction(activeReference)}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#0B1325] text-white text-sm font-semibold hover:bg-[#1A284C] disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${reconciling ? 'animate-spin' : ''}`} />
                  {reconciling ? 'Checking Status...' : 'Reconcile Payment Status'}
                </button>
              )}
              <Link
                href="/"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl border border-[#EADBC8] text-[#0B1325] text-sm font-medium hover:bg-[#FAF8F5]"
              >
                Return to Home
              </Link>
            </div>
          </div>
        )}

        {/* Failure / Cancelled View */}
        {phase === 'failed' && (
          <div className="bg-white border border-red-200 rounded-2xl p-6 sm:p-8 shadow-sm text-center">
            <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-4">
              <XCircle className="w-9 h-9 text-red-600" />
            </div>
            <h2 className="text-2xl font-serif font-bold text-[#0B1325] mb-2">
              Payment Not Completed
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto mb-4">
              {actionError ||
                transaction?.failureReason ||
                'The payment was cancelled, declined, or could not be verified.'}
            </p>
            {activeReference && (
              <p className="text-xs font-mono text-slate-500 mb-6">
                Reference: {activeReference}
              </p>
            )}
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              {activeReference && (
                <button
                  type="button"
                  disabled={reconciling}
                  onClick={() => reconcileTransaction(activeReference)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-[#EADBC8] text-[#0B1325] text-sm font-semibold hover:bg-[#FAF8F5] disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${reconciling ? 'animate-spin' : ''}`} />
                  {reconciling ? 'Checking...' : 'Reconcile Status First'}
                </button>
              )}
              <button
                type="button"
                onClick={handleResetForNewPayment}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#0B1325] text-white text-sm font-semibold hover:bg-[#1A284C] cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 text-[#C5A880]" />
                Try Another Payment
              </button>
            </div>
          </div>
        )}

        {/* Payment Form */}
        {(phase === 'form' || phase === 'initiating' || phase === 'verifying') && (
          <form
            onSubmit={handlePayNow}
            noValidate
            className="bg-white border border-[#EADBC8] rounded-2xl p-6 sm:p-8 shadow-sm space-y-6"
          >
            {/* Merchant Identity */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#EADBC8]">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-500">Merchant</p>
                <p className="font-semibold text-[#0B1325]">{config.merchantName}</p>
              </div>
              <div className="text-right">
                <p className="text-xs uppercase tracking-wider text-slate-500">Access</p>
                <p className="text-xs font-medium text-[#0B1325]">
                  {config.authLabel || 'Authorized User'}
                </p>
              </div>
            </div>

            {actionError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                {actionError}
              </div>
            )}

            {/* Amount Selector */}
            <div>
              <label className="block text-sm font-semibold text-[#0B1325] mb-2">
                Select Payment Amount (INR)
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-3">
                {SUGGESTED_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    disabled={phase !== 'form'}
                    onClick={() => {
                      setSelectedPreset(amt)
                      setAmountInput(String(amt))
                      setFormErrors((prev) => ({ ...prev, amount: '' }))
                    }}
                    className={`py-2.5 px-3 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                      selectedPreset === amt
                        ? 'bg-[#0B1325] text-white border-[#0B1325]'
                        : 'bg-[#FAF8F5] text-[#0B1325] border-[#EADBC8] hover:border-[#C5A880]'
                    }`}
                  >
                    ₹{amt}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={phase !== 'form'}
                  onClick={() => setSelectedPreset('custom')}
                  className={`py-2.5 px-3 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ${
                    selectedPreset === 'custom'
                      ? 'bg-[#0B1325] text-white border-[#0B1325]'
                      : 'bg-[#FAF8F5] text-[#0B1325] border-[#EADBC8] hover:border-[#C5A880]'
                  }`}
                >
                  Custom Amount
                </button>
              </div>

              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 font-semibold">
                  ₹
                </span>
                <input
                  id="payment-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={config.minAmountInr}
                  max={config.maxAmountInr}
                  disabled={phase !== 'form'}
                  value={amountInput}
                  onChange={(e) => {
                    setSelectedPreset('custom')
                    setAmountInput(e.target.value)
                  }}
                  aria-label="Payment amount in INR"
                  className="w-full pl-8 pr-4 py-2.5 rounded-xl border border-[#EADBC8] bg-white text-[#0B1325] font-semibold focus:outline-none focus:ring-2 focus:ring-[#C5A880]"
                />
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Permitted range: ₹{config.minAmountInr} – ₹{config.maxAmountInr} INR
              </p>
              {formErrors.amount && (
                <p className="text-xs text-red-600 mt-1">{formErrors.amount}</p>
              )}
            </div>

            {/* Customer Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="customer-name"
                  className="block text-sm font-semibold text-[#0B1325] mb-1.5"
                >
                  Full Name *
                </label>
                <input
                  id="customer-name"
                  type="text"
                  required
                  disabled={phase !== 'form'}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EADBC8] bg-white text-[#0B1325] text-sm focus:outline-none focus:ring-2 focus:ring-[#C5A880]"
                />
                {formErrors.fullName && (
                  <p className="text-xs text-red-600 mt-1">{formErrors.fullName}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="customer-email"
                  className="block text-sm font-semibold text-[#0B1325] mb-1.5"
                >
                  Email Address *
                </label>
                <input
                  id="customer-email"
                  type="email"
                  required
                  disabled={phase !== 'form'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EADBC8] bg-white text-[#0B1325] text-sm focus:outline-none focus:ring-2 focus:ring-[#C5A880]"
                />
                {formErrors.email && (
                  <p className="text-xs text-red-600 mt-1">{formErrors.email}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="customer-mobile"
                  className="block text-sm font-semibold text-[#0B1325] mb-1.5"
                >
                  Mobile Number *
                </label>
                <input
                  id="customer-mobile"
                  type="tel"
                  required
                  disabled={phase !== 'form'}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EADBC8] bg-white text-[#0B1325] text-sm focus:outline-none focus:ring-2 focus:ring-[#C5A880]"
                />
                {formErrors.mobile && (
                  <p className="text-xs text-red-600 mt-1">{formErrors.mobile}</p>
                )}
              </div>
            </div>

            {/* Purpose & Notes */}
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="payment-purpose"
                  className="block text-sm font-semibold text-[#0B1325] mb-1.5"
                >
                  Payment Purpose or Reference *
                </label>
                <input
                  id="payment-purpose"
                  type="text"
                  required
                  disabled={phase !== 'form'}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="e.g., Live Payment Gateway Demonstration"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EADBC8] bg-white text-[#0B1325] text-sm focus:outline-none focus:ring-2 focus:ring-[#C5A880]"
                />
                {formErrors.purpose && (
                  <p className="text-xs text-red-600 mt-1">{formErrors.purpose}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="payment-notes"
                  className="block text-sm font-semibold text-[#0B1325] mb-1.5"
                >
                  Optional Notes
                </label>
                <textarea
                  id="payment-notes"
                  rows={2}
                  disabled={phase !== 'form'}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional reference notes"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EADBC8] bg-white text-[#0B1325] text-sm focus:outline-none focus:ring-2 focus:ring-[#C5A880]"
                />
              </div>
            </div>

            {/* Live Payment Notice & Explicit Acknowledgement */}
            <div className="rounded-xl border border-[#EADBC8] bg-[#FAF8F5] p-4 space-y-3">
              <p className="text-xs sm:text-sm text-[#0B1325] font-medium">
                This is a live payment demonstration. Real money will be deducted from your
                selected payment method.
              </p>
              <label className="flex items-start gap-2.5 cursor-pointer text-xs sm:text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  disabled={phase !== 'form'}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#EADBC8] text-[#0B1325] focus:ring-[#C5A880]"
                />
                <span>
                  I understand this payment uses the official Razorpay checkout and confirm that
                  I am authorized to complete this transaction.
                </span>
              </label>
              {formErrors.acknowledged && (
                <p className="text-xs text-red-600">{formErrors.acknowledged}</p>
              )}
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={phase !== 'form' || !config.canInitiateNewPayment || !acknowledged}
              className="w-full py-3.5 px-6 rounded-xl bg-[#0B1325] text-white font-semibold text-sm sm:text-base flex items-center justify-center gap-2.5 hover:bg-[#1A284C] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {phase === 'initiating' ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-[#C5A880]" />
                  <span>Creating Secure Order...</span>
                </>
              ) : phase === 'verifying' ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-[#C5A880]" />
                  <span>Verifying Payment Signature...</span>
                </>
              ) : (
                <>
                  <CreditCard className="w-4 h-4 text-[#C5A880]" />
                  <span>Pay ₹{amountInput || '0'} Now via Razorpay</span>
                </>
              )}
            </button>

            <div className="flex items-center justify-center gap-2 text-xs text-slate-500 pt-1">
              <Lock className="w-3.5 h-3.5 text-[#C5A880]" />
              <span>
                256-bit SSL Encrypted • UPI, Cards, Netbanking & Wallets handled securely by
                Razorpay
              </span>
            </div>
          </form>
        )}
      </div>
    </section>
  )
}

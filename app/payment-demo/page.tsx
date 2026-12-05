import { Suspense } from 'react'
import type { Metadata } from 'next'
import { PaymentDemoClient } from '@/components/payments/payment-demo-client'

export const metadata: Metadata = {
  title: 'Secure Payment Gateway Demo | AS Events',
  description: 'Experience secure online payments powered by Razorpay.',
  robots: {
    index: false,
    follow: false,
  },
}

export default function PaymentDemoPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[70vh] flex items-center justify-center bg-[#FAF8F5] text-sm text-[#0B1325]">
          Loading payment interface...
        </div>
      }
    >
      <PaymentDemoClient />
    </Suspense>
  )
}

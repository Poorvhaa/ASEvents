import { jsPDF } from 'jspdf'
import type { SanitizedPaymentTransaction } from './types'

export function downloadPaymentReceiptPdf(
  tx: SanitizedPaymentTransaction,
  merchantName = 'AS Events'
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })

  // Header band
  doc.setFillColor(11, 19, 37) // #0B1325 Navy
  doc.rect(0, 0, 210, 38, 'F')

  doc.setTextColor(197, 168, 128) // #C5A880 Gold
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(20)
  doc.text(merchantName.toUpperCase(), 18, 18)

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text('PAYMENT ACKNOWLEDGEMENT RECEIPT', 18, 27)

  const envLabel = tx.environment === 'live' ? 'LIVE MODE' : 'TEST MODE'
  doc.setFontSize(9)
  doc.text(envLabel, 192, 18, { align: 'right' })

  // Status banner
  doc.setFillColor(245, 239, 235)
  doc.roundedRect(18, 46, 174, 18, 3, 3, 'F')
  doc.setTextColor(11, 19, 37)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text(`Amount Paid: INR ${tx.amountInr}`, 24, 57)

  doc.setTextColor(16, 185, 129)
  doc.text(
    `Status: ${tx.paymentStatus.toUpperCase()} (${tx.verificationStatus.toUpperCase()})`,
    186,
    57,
    { align: 'right' }
  )

  // Details table
  const rows: Array<[string, string]> = [
    ['Internal Reference', tx.reference],
    ['Razorpay Payment ID', tx.paymentId || 'N/A'],
    ['Razorpay Order ID', tx.orderId || 'N/A'],
    ['Customer Name', tx.customerName],
    ['Customer Email', tx.customerEmail],
    ['Customer Mobile', tx.customerMobile],
    ['Payment Purpose', tx.paymentPurpose],
    ['Payment Method', tx.paymentMethod ? tx.paymentMethod.toUpperCase() : 'Razorpay Checkout'],
    ['Currency', tx.currency],
    [
      'Transaction Date & Time',
      new Date(tx.capturedAt || tx.createdAt).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'medium',
      }),
    ],
  ]

  let y = 76
  doc.setFontSize(10)
  for (const [label, value] of rows) {
    doc.setDrawColor(234, 219, 200)
    doc.line(18, y + 3, 192, y + 3)

    doc.setFont('helvetica', 'bold')
    doc.setTextColor(100, 116, 139)
    doc.text(label, 18, y)

    doc.setFont('helvetica', 'normal')
    doc.setTextColor(11, 19, 37)
    doc.text(String(value).slice(0, 65), 82, y)

    y += 10
  }

  // Disclaimer footer
  y += 8
  doc.setFontSize(8.5)
  doc.setTextColor(100, 116, 139)
  const disclaimer = [
    'Important Notice:',
    '1. This document is a payment acknowledgement receipt, not a GST tax invoice.',
    '2. Payment capture confirms authorization & capture by Razorpay; bank settlement follows merchant settlement cycles.',
    '3. Refunds, if applicable, are processed via Razorpay Dashboard and subject to gateway timelines and charges.',
  ]
  for (const line of disclaimer) {
    doc.text(line, 18, y)
    y += 5
  }

  doc.save(`AS-Events-Receipt-${tx.reference}.pdf`)
}

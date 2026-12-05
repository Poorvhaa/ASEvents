export type PaymentEnvironment = 'test' | 'live'

export type PaymentStatus =
  | 'created'
  | 'pending'
  | 'authorized'
  | 'captured'
  | 'failed'
  | 'cancelled'
  | 'partially_refunded'
  | 'refunded'

export type VerificationStatus = 'unverified' | 'verified' | 'failed'

export type WebhookProcessingStatus = 'received' | 'processed' | 'ignored' | 'failed'

export interface PaymentTransactionRecord {
  id: string
  public_reference: string
  idempotency_key: string | null
  customer_name: string
  customer_email: string
  customer_mobile: string
  payment_purpose: string
  notes: string | null
  amount_paise: number
  currency: string
  razorpay_order_id: string | null
  razorpay_payment_id: string | null
  payment_method: string | null
  payment_status: PaymentStatus
  verification_status: VerificationStatus
  payment_environment: PaymentEnvironment
  failure_reason: string | null
  refund_amount_paise: number
  razorpay_refund_id: string | null
  settlement_status: string
  created_at: string
  updated_at: string
  captured_at: string | null
}

export interface SanitizedPaymentTransaction {
  reference: string
  customerName: string
  customerEmail: string
  customerMobile: string
  paymentPurpose: string
  notes: string | null
  amountPaise: number
  amountInr: string
  currency: string
  orderId: string | null
  paymentId: string | null
  paymentMethod: string | null
  paymentStatus: PaymentStatus
  verificationStatus: VerificationStatus
  environment: PaymentEnvironment
  failureReason: string | null
  refundAmountPaise: number
  razorpayRefundId: string | null
  settlementStatus: string
  createdAt: string
  updatedAt: string
  capturedAt: string | null
}

export interface PaymentWebhookEventRecord {
  id: string
  razorpay_event_id: string
  event_type: string
  razorpay_order_id: string | null
  razorpay_payment_id: string | null
  payment_environment: PaymentEnvironment
  processing_status: WebhookProcessingStatus
  payload: Record<string, unknown>
  error_message: string | null
  created_at: string
  processed_at: string | null
}

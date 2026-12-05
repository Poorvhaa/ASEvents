# AS Events — Razorpay Payment Gateway Integration Guide

## 1. Overview & Architecture

This integration adds a standalone, restricted-access Razorpay payment demonstration (`/payment-demo`) and admin payment monitoring (`/admin`) to the AS Events Next.js application without introducing e-commerce, carts, or event booking flows.

### Implemented Files
- **Database Migrations & Schema**:
  - `supabase/migrations/20261205000000_create_razorpay_payments.sql`
  - `supabase/schema.sql`
  - `lib/db/schema.ts`
- **Backend Payment Core (`lib/payments/`)**:
  - `config.ts` — Mode (`test`/`live`), key prefix validation (`rzp_test_`/`rzp_live_`), INR limits, and emergency kill switch (`LIVE_PAYMENTS_ENABLED`).
  - `crypto.ts` — Constant-time HMAC-SHA256 verification for Checkout signatures (`serverOrderId + "|" + razorpay_payment_id`) and Webhook signatures (`rawBody`).
  - `validation.ts` — Zod validation, exact integer paise conversion (`parseInrToPaise`), sanitization, and PII log redaction.
  - `state.ts` — Monotonic payment state machine preventing finalized states (`captured`, `partially_refunded`, `refunded`) from regressing.
  - `auth.ts` — Authorization via Admin cookie session or expiring HMAC-SHA256 invitation tokens.
  - `razorpay-client.ts` — Official `razorpay` Node.js SDK wrapper.
  - `repository.ts` — Supabase service-role persistence for `payment_transactions` and `payment_webhook_events`.
  - `reconcile.ts` — Server-side reconciliation against Razorpay Orders/Payments APIs.
  - `webhook-handler.ts` — Idempotent, out-of-order-safe webhook event processor.
  - `receipt-pdf.ts` — Client-side PDF **Payment Acknowledgement Receipt** generator (`jspdf`).
- **API Routes (`app/api/payments/` & `app/api/admin/payments/`)**:
  - `GET /api/payments/config` — Public-safe gateway configuration and authorization status.
  - `POST /api/payments/invite` — Admin-only endpoint to generate expiring `/payment-demo?invite=...` links.
  - `POST /api/payments/create-order` — Authenticated order creation with server-side amount validation, idempotency key support, and DB persistence.
  - `POST /api/payments/verify` — Server-stored `order_id` binding, HMAC-SHA256 verification, and direct Razorpay API fetch verification.
  - `POST /api/payments/webhook` — Raw-body `X-Razorpay-Signature` verification, event deduplication, and idempotent state updates.
  - `GET /api/payments/status/[reference]` — Authenticated status check with automatic Razorpay reconciliation for pending/authorized transactions.
  - `POST /api/payments/cancel` — Safe checkout-dismissal handler that reconciles first and never overrides captured payments.
  - `GET /api/admin/payments` — Admin-only payment summary metrics and filterable transaction history.
- **UI**:
  - `app/payment-demo/page.tsx` & `components/payments/payment-demo-client.tsx`
  - `components/admin/payment-monitoring-section.tsx` (integrated into `app/admin/page.tsx`)

---

## 2. Environment Variables

Configure these in `.env.local` (local) and Vercel Project Settings (Preview = Test Mode, Production = Live Mode only after approval):

```env
RAZORPAY_MODE=test
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...
PAYMENT_MIN_AMOUNT_INR=1
PAYMENT_MAX_AMOUNT_INR=1000
LIVE_PAYMENTS_ENABLED=false
NEXT_PUBLIC_MERCHANT_NAME=AS Events
PAYMENT_INVITE_SECRET=
APP_BASE_URL=https://YOUR-ACTUAL-DOMAIN
```

> **Important:** `RAZORPAY_KEY_ID` must start with `rzp_test_` when `RAZORPAY_MODE=test`, and `rzp_live_` when `RAZORPAY_MODE=live`. Mixing modes is rejected at runtime.

---

## 3. Database Migration

Run the migration in your Supabase SQL Editor (or via Supabase CLI `supabase db push`):

- `supabase/migrations/20261205000000_create_razorpay_payments.sql`

This creates `payment_transactions` and `payment_webhook_events` with unique constraints on `public_reference`, `idempotency_key`, `razorpay_order_id`, `razorpay_payment_id`, and `razorpay_event_id`, and enables Row Level Security (service role access only).

---

## 4. Razorpay Dashboard Configuration Guide

1. **API Keys**:
   - In Razorpay Dashboard, switch to **Test Mode** first and generate API Keys (`rzp_test_...` and secret).
   - After merchant KYC/website approval, switch to **Live Mode** and generate Live API Keys (`rzp_live_...` and secret).
2. **Webhook Setup**:
   - Go to **Account & Settings → Webhooks → Add New Webhook**.
   - **Webhook URL**: `https://YOUR-ACTUAL-DOMAIN/api/payments/webhook`
   - **Secret**: Set a strong random secret and store it as `RAZORPAY_WEBHOOK_SECRET` in Vercel.
   - **Active Events**:
     - `payment.authorized`
     - `payment.captured`
     - `payment.failed`
     - `order.paid`
     - `refund.created`
     - `refund.processed`
     - `refund.failed`
3. **Payment Capture**:
   - Enable **Auto-Capture** in Razorpay Dashboard (or ensure payments are captured within the authorization window).

---

## 5. Security Review Summary

- **No Secret Exposure**: Only `RAZORPAY_KEY_ID` (public key) is ever returned to the browser. `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, and `ADMIN_PASSWORD` remain strictly server-side.
- **Amount & Order Integrity**: Amounts are validated server-side, converted to integer paise without floating-point rounding errors, and bound to the server-stored `razorpay_order_id`.
- **Constant-Time Verification**: Both Checkout signatures and Webhook raw-body signatures use `crypto.timingSafeEqual`.
- **Access Control**: `/payment-demo` and all payment initiation/status APIs require either an authenticated Admin session or an expiring HMAC-SHA256 invitation token.
- **Rate Limiting & Idempotency**: All payment endpoints enforce IP rate limiting (`checkRateLimit`), and `create-order` deduplicates via `idempotency_key`.
- **Emergency Kill Switch**: Setting `LIVE_PAYMENTS_ENABLED=false` immediately blocks new live payment orders while keeping `verify`, `webhook`, and `status` reconciliation active.
- **PII Protection**: Server logs redact customer names, emails, and mobile numbers (`redactPiiForLog`).

---

## 6. Deployment & Live Acceptance Test Checklist

1. Deploy `feature/razorpay-live-payment` to Vercel Preview in **Test Mode** (`RAZORPAY_MODE=test`).
2. Apply the Supabase SQL migration.
3. Complete end-to-end Test Mode verification (₹10 test payment, signature verification, webhook delivery, PDF receipt, and admin dashboard check).
4. Once merchant approval is confirmed, set Production environment variables in Vercel:
   - `RAZORPAY_MODE=live`
   - `RAZORPAY_KEY_ID=rzp_live_...`
   - `RAZORPAY_KEY_SECRET=...`
   - `RAZORPAY_WEBHOOK_SECRET=...`
   - `LIVE_PAYMENTS_ENABLED=true`
5. Open `https://YOUR-ACTUAL-DOMAIN/payment-demo` as Admin (or via an Admin-generated invite link), complete an authorized ₹10 live transaction, and verify:
   - Captured status on `/payment-demo` and downloadable PDF receipt.
   - Matching record in Razorpay Live Dashboard and `payment_transactions` table.
   - If authorized, initiate a refund from Razorpay Dashboard and verify `refund.processed` updates the local DB record.

---

## 7. Rollback Instructions

- **Immediate Kill Switch (Zero Downtime)**: Set `LIVE_PAYMENTS_ENABLED=false` in Vercel Production Environment Variables and redeploy (or toggle via Vercel CLI). New live payments stop immediately while existing payment verification and webhook reconciliation continue working.
- **Full Code Rollback**: Revert to the previous production deployment in Vercel Dashboard or `git checkout main`.

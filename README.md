# AS Events

AS Events web application built with **Next.js 15 (App Router)**, **React 19**, **Tailwind CSS v4**, **Supabase**, and **Razorpay**.

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and configure required credentials (Supabase, Admin password/session secret, Razorpay keys, etc.).
3. Run the development server:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Start local development server (Turbopack)
- `npm run build` — Build production bundle
- `npm run start` — Start production server
- `npm run type-check` — Run TypeScript compiler check (`tsc --noEmit`)
- `npm run lint` — Run ESLint
- `npm test` — Run automated unit tests (`tests/payments.test.ts`)

## Razorpay Payment Gateway Demo

A restricted-access Razorpay payment demonstration is available at `/payment-demo`, with admin transaction monitoring at `/admin`.

See [RAZORPAY_INTEGRATION.md](./RAZORPAY_INTEGRATION.md) for complete setup, security controls, webhook configuration, and live-mode activation instructions.

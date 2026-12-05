import Razorpay from 'razorpay'
import { getRazorpayConfig, validateRazorpayConfig } from './config'

export function createRazorpayClient() {
  const config = getRazorpayConfig()
  const validation = validateRazorpayConfig(config)
  if (!validation.valid) {
    throw new Error(`Invalid Razorpay configuration: ${validation.errors.join(' ')}`)
  }

  return new Razorpay({
    key_id: config.keyId,
    key_secret: config.keySecret,
  })
}

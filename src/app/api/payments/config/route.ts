import { handle, json } from "@/server/http";
import { paymentGateway } from "@/server/payments/razorpay";
import { paymentsInfo } from "@/server/services/payments";

/** Whether "Pay online" (Razorpay test mode) is offered, and the public key id for Checkout. */
export async function GET() {
  return handle(async () => json(paymentsInfo(paymentGateway())));
}

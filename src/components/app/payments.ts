"use client";

import { useEffect, useState } from "react";
import { api } from "../api";

/** Online payment (Razorpay TEST MODE). Hidden entirely unless the server has test keys. */

export interface PaymentsConfig {
  enabled: boolean;
  test_mode: boolean;
  key_id: string | null;
}

export interface PaymentStart {
  payment_id: string;
  key_id: string;
  razorpay_order_id: string;
  amount_paise: number;
  currency: "INR";
  total_rupees: number;
  restaurant_name: string;
  expires_at: string;
}

/** What Checkout's success handler receives; posted as-is to /api/payments/verify. */
export interface CheckoutSuccess {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open(): void;
  on(event: "payment.failed", cb: (r: { error?: { description?: string } }) => void): void;
}
type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayInstance;

let configPromise: Promise<PaymentsConfig> | null = null;

/** Fetched once per page load. Any failure means "not offered". */
export function usePaymentsConfig(): PaymentsConfig | null {
  const [cfg, setCfg] = useState<PaymentsConfig | null>(null);
  useEffect(() => {
    let alive = true;
    configPromise ??= api<PaymentsConfig>("/api/payments/config").then((r) =>
      r.ok ? r.data : { enabled: false, test_mode: true, key_id: null },
    );
    void configPromise.then((c) => alive && setCfg(c));
    return () => {
      alive = false;
    };
  }, []);
  return cfg;
}

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
let scriptPromise: Promise<RazorpayCtor | null> | null = null;

/** Load Razorpay's Standard Checkout script on demand (only when the user pays online). */
export function loadCheckout(): Promise<RazorpayCtor | null> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  scriptPromise ??= new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = CHECKOUT_SRC;
    s.async = true;
    s.onload = () => resolve(w.Razorpay ?? null);
    s.onerror = () => {
      scriptPromise = null; // allow a retry
      resolve(null);
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/**
 * Open Checkout for a started payment. Resolves with the success payload, or null
 * if the user closed it. Failed attempts are reported via onFailed; Checkout lets
 * the user retry inside the same window.
 */
export async function openCheckout(
  start: PaymentStart,
  onFailed: (message: string) => void,
): Promise<CheckoutSuccess | null | "unavailable"> {
  const Razorpay = await loadCheckout();
  if (!Razorpay) return "unavailable";
  return new Promise((resolve) => {
    const rzp = new Razorpay({
      key: start.key_id,
      amount: start.amount_paise,
      currency: start.currency,
      order_id: start.razorpay_order_id,
      name: "Twiggy",
      description: `${start.restaurant_name} (test mode, no real money)`,
      theme: { color: "#C2410C" },
      handler: (r: CheckoutSuccess) => resolve(r),
      modal: { ondismiss: () => resolve(null), confirm_close: true },
    });
    rzp.on("payment.failed", (r) => onFailed(r.error?.description ?? "Payment failed"));
    rzp.open();
  });
}

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  PAY_ON_DELIVERY: "Cash on delivery",
  NOT_CHARGED: "Cash on delivery · not charged",
  PAID: "Paid online (test mode)",
  REFUND_PENDING: "Refund in progress",
  REFUNDED: "Refunded",
};

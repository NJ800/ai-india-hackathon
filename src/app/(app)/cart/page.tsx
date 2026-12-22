import type { Metadata } from "next";
import { CartPage } from "@/components/shop/cart-page";

export const metadata: Metadata = { title: "Cart · Twiggy" };

export default function Page() {
  return <CartPage />;
}

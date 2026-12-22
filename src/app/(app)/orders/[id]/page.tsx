import type { Metadata } from "next";
import { OrderDetailPage } from "@/components/shop/order-detail-page";

export const metadata: Metadata = { title: "Order · Twiggy" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderDetailPage orderId={id} />;
}

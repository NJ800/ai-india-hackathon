import type { Metadata } from "next";
import { MenuPage } from "@/components/shop/menu-page";

export const metadata: Metadata = { title: "Menu · Twiggy" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MenuPage restaurantId={id} />;
}

import type { Metadata } from "next";
import { RestaurantsPage } from "@/components/shop/restaurants-page";

export const metadata: Metadata = { title: "Restaurants · Twiggy" };

export default function Page() {
  return <RestaurantsPage />;
}

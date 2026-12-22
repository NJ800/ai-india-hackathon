import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Twiggy: food ordering with Genie",
    short_name: "Twiggy",
    description:
      "Order food from 120 restaurants, or ask Genie. Your diet and allergies are enforced.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#FBF8F3",
    theme_color: "#C2410C",
    categories: ["food", "shopping"],
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Ask Genie", url: "/genie" },
      { name: "My orders", url: "/orders" },
    ],
  };
}

import type { Metadata } from "next";
import { GenieApp } from "@/components/genie/genie-app";

export const metadata: Metadata = { title: "Genie · Twiggy" };

export default function GeniePage() {
  return <GenieApp />;
}

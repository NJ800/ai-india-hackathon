import type { Metadata, Viewport } from "next";
import { Anek_Latin, Geist } from "next/font/google";
import { ServiceWorkerRegister } from "@/components/app/sw-register";
import { ThemeProvider } from "@/components/app/theme";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// Body: Geist (tabular figures for prices). Headings: Anek Latin (Ek Type), weight 650.
// latin-ext holds the ₹ glyph, and only listed subsets are preloaded.
const body = Geist({ subsets: ["latin", "latin-ext"], variable: "--font-body" });
const display = Anek_Latin({ subsets: ["latin", "latin-ext"], variable: "--font-display" });

export const metadata: Metadata = {
  title: "Twiggy",
  description: "Food ordering with Genie, Twiggy's ordering assistant",
  applicationName: "Twiggy",
  appleWebApp: { capable: true, title: "Twiggy", statusBarStyle: "default" },
  icons: { apple: "/icons/192" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#6A2450" },
    { media: "(prefers-color-scheme: dark)", color: "#17131A" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${body.variable} ${display.variable}`} suppressHydrationWarning>
      <body className="min-h-screen">
        <ThemeProvider>
          {children}
          <Toaster position="bottom-center" />
          <ServiceWorkerRegister />
        </ThemeProvider>
      </body>
    </html>
  );
}

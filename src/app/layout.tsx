import type { Metadata, Viewport } from "next";
import { Geist, Newsreader } from "next/font/google";
import { ServiceWorkerRegister } from "@/components/app/sw-register";
import { ThemeProvider } from "@/components/app/theme";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// Body: Geist (tabular figures for prices). Headings: Newsreader, an editorial serif.
const body = Geist({ subsets: ["latin"], variable: "--font-body" });
const display = Newsreader({ subsets: ["latin"], variable: "--font-display" });

export const metadata: Metadata = {
  title: "Twiggy",
  description: "Food ordering with Genie, Twiggy's ordering assistant",
  applicationName: "Twiggy",
  appleWebApp: { capable: true, title: "Twiggy", statusBarStyle: "default" },
  icons: { apple: "/icons/192" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#C2410C" },
    { media: "(prefers-color-scheme: dark)", color: "#1C1917" },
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
